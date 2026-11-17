"""Small OpenAI-compatible JSON chat client; credentials stay in backend settings."""
import json
import logging
import re
import socket
import ssl

import httpx

from app.core.config import Settings

logger = logging.getLogger(__name__)
APINEX_BASE_URL = "https://api.apinex.bond/v1"


class ProviderUnavailable(Exception):
    pass


class InvalidProviderResponse(Exception):
    def __init__(self, message: str, category: str = "provider_response_invalid"):
        super().__init__(message)
        self.category = category


def _invalid_provider_response(category: str, message: str) -> InvalidProviderResponse:
    logger.warning("LLM provider response rejected category=%s", category)
    return InvalidProviderResponse(message, category)


def _safe_identifier(value: object, secret: str | None) -> str:
    """Keep provider diagnostics to short machine identifiers, never arbitrary text."""
    if (not isinstance(value, str) or len(value) > 48 or
            re.search(r"(?i)(sk[-_]|or[-_]v1[-_]|AIza|Bearer)", value) or
            (secret and secret in value)):
        return "unknown"
    return value if re.fullmatch(r"[A-Za-z0-9_.:-]{1,80}", value) else "unknown"


def _diagnostic_message(status: int, upstream_message: str) -> str:
    """Map upstream text to a safe summary; never log the raw error message."""
    message = upstream_message.casefold()
    if "response_format" in message or "json_object" in message or "json mode" in message:
        return "provider rejected JSON response options"
    if "model" in message:
        return "configured model was rejected or unavailable"
    if "api key" in message or "authentication" in message or "unauthorized" in message:
        return "provider rejected authentication"
    if "credit" in message or "quota" in message or "billing" in message:
        return "provider reports a quota or billing restriction"
    if "rate limit" in message:
        return "provider rate limit reached"
    if status in (400, 422):
        return "provider rejected request parameters"
    if status in (401, 403):
        return "provider rejected access"
    if status == 404:
        return "provider endpoint or model was not found"
    if status == 429:
        return "provider rate or quota limit reached"
    if status >= 500:
        return "provider or upstream model service failed"
    return "provider request was rejected"


def _log_http_error(status: int, response_body: bytes, api_key: str | None) -> None:
    try:
        body = json.loads(response_body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        body = {}
    detail = body.get("error", {}) if isinstance(body, dict) else {}
    if not isinstance(detail, dict):
        detail = {}
    code = _safe_identifier(detail.get("code"), api_key)
    category = _safe_identifier(detail.get("type") or detail.get("category"), api_key)
    upstream_message = detail.get("message", "")
    summary = _diagnostic_message(status, upstream_message if isinstance(upstream_message, str) else "")
    # Deliberately omit URL, headers, request body, and raw upstream message.
    logger.warning(
        "LLM provider HTTP failure status=%d category=%s code=%s diagnostic=%s",
        status,
        category,
        code,
        summary,
    )


def _transport_phase(error: httpx.TransportError) -> str:
    if isinstance(error, httpx.ProxyError):
        return "proxy"
    if isinstance(error, httpx.ConnectTimeout):
        return "connect_timeout"
    if isinstance(error, httpx.ReadTimeout):
        return "read_timeout"
    if isinstance(error, httpx.WriteTimeout):
        return "write_timeout"
    if isinstance(error, httpx.PoolTimeout):
        return "connection_pool_timeout"

    cause: BaseException | None = error
    seen: set[int] = set()
    while cause is not None and id(cause) not in seen:
        seen.add(id(cause))
        if isinstance(cause, ssl.SSLError):
            return "tls"
        if isinstance(cause, socket.gaierror):
            return "dns"
        cause = cause.__cause__ or cause.__context__

    if isinstance(error, httpx.ConnectError):
        return "connect"
    if isinstance(error, httpx.ReadError):
        return "read"
    if isinstance(error, httpx.WriteError):
        return "write"
    if isinstance(error, httpx.RemoteProtocolError):
        return "remote_protocol"
    return "transport"


def _log_transport_error(error: httpx.RequestError) -> None:
    # Log only fixed exception/phase labels. Do not log exception text or request URL.
    phase = _transport_phase(error) if isinstance(error, httpx.TransportError) else "request"
    logger.warning(
        "LLM provider transport failure phase=%s exception=%s",
        phase,
        type(error).__name__,
    )


def _read_limited(response: httpx.Response, limit: int) -> bytes:
    body = bytearray()
    for chunk in response.iter_bytes(chunk_size=16_384):
        remaining = limit + 1 - len(body)
        body.extend(chunk[:remaining])
        if len(body) > limit:
            break
    return bytes(body)


def _extract_text_content(body: object) -> str:
    """Extract only documented plain text forms; reject partial/non-text answers."""
    if not isinstance(body, dict):
        raise _invalid_provider_response("provider_envelope_invalid", "LLM provider returned an unexpected response")
    if body.get("error") is not None:
        # OpenRouter may report a generation error inside a successful HTTP envelope.
        raise _invalid_provider_response("provider_reported_error", "LLM provider reported a generation error")

    choices = body.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        raise _invalid_provider_response("provider_envelope_missing_fields", "LLM provider returned an unexpected response")
    choice = choices[0]
    finish_reason = choice.get("finish_reason")
    if finish_reason == "length":
        raise _invalid_provider_response("truncated_response", "LLM provider response was truncated")
    if finish_reason == "content_filter":
        raise _invalid_provider_response("provider_refusal", "LLM provider filtered the consultation response")
    if finish_reason == "tool_calls":
        raise _invalid_provider_response("provider_tool_call_unexpected", "LLM provider returned an unsupported tool call")
    if finish_reason == "error" or choice.get("error") is not None:
        raise _invalid_provider_response("provider_reported_error", "LLM provider reported a generation error")

    message = choice.get("message")
    if not isinstance(message, dict):
        raise _invalid_provider_response("provider_message_invalid", "LLM provider returned an unexpected response")
    if message.get("role") not in (None, "assistant"):
        raise _invalid_provider_response("provider_message_invalid", "LLM provider returned an unexpected response")
    if message.get("tool_calls"):
        raise _invalid_provider_response("provider_tool_call_unexpected", "LLM provider returned an unsupported tool call")
    if message.get("refusal"):
        raise _invalid_provider_response("provider_refusal", "LLM provider refused the consultation")

    content = message.get("content")
    if isinstance(content, str):
        text = content
    elif isinstance(content, list):
        # OpenRouter documents Chat Completions response message.content as
        # string | null. Content-part arrays are documented for request messages
        # and the Responses API, not this response field, so reject rather than
        # silently interpreting a different response contract.
        raise _invalid_provider_response("provider_content_unsupported_format", "LLM provider returned an unsupported content format")
    elif content is None:
        if message.get("reasoning") or message.get("reasoning_details"):
            raise _invalid_provider_response("reasoning_only_response", "LLM provider returned no consultation content")
        raise _invalid_provider_response("provider_content_missing", "LLM provider returned no consultation content")
    else:
        content_type = type(content).__name__
        if content_type not in {"dict", "int", "float", "bool"}:
            content_type = "other"
        logger.warning("LLM provider response rejected category=provider_content_not_text content_type=%s", content_type)
        raise InvalidProviderResponse("LLM provider content was not text", "provider_content_not_text")

    if not text.strip():
        raise _invalid_provider_response("empty_response", "LLM provider returned empty content")
    return text


def complete_json(messages: list[dict[str, str]], settings: Settings) -> str:
    if settings.llm_provider == "openrouter":
        api_key = settings.llm_api_key
        model = settings.llm_model
        base_url = settings.llm_base_url
    elif settings.llm_provider == "apinex":
        api_key = settings.apinex_api_key
        model = settings.apinex_model
        base_url = APINEX_BASE_URL
    else:  # Defensive guard if Settings is constructed outside Pydantic validation.
        raise ProviderUnavailable("Selected LLM provider is invalid")

    if not api_key or not model or not model.strip():
        raise ProviderUnavailable("LLM provider is not configured")

    url = f"{base_url.rstrip('/')}/chat/completions"
    payload = json.dumps({
        "model": model,
        "messages": messages,
        "temperature": 0.1,
        "response_format": {"type": "json_object"},
    }).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {api_key.get_secret_value()}",
        "Content-Type": "application/json",
    }
    try:
        # Keep the consultation route synchronous and use the same HTTPX stack
        # exercised by the local connectivity check. trust_env uses configured proxies.
        with httpx.Client(timeout=settings.llm_timeout_seconds, trust_env=True) as client:
            with client.stream("POST", url, content=payload, headers=headers) as response:
                if not 200 <= response.status_code < 300:
                    _log_http_error(response.status_code, _read_limited(response, 64_000), api_key.get_secret_value())
                    raise ProviderUnavailable("LLM provider request failed")
                response_bytes = _read_limited(response, 1_000_000)
            if len(response_bytes) > 1_000_000:
                raise InvalidProviderResponse("LLM provider response exceeded the size limit", "provider_response_too_large")
            body = json.loads(response_bytes)
    except InvalidProviderResponse as exc:
        logger.warning("LLM provider response rejected category=%s", exc.category)
        raise
    except httpx.RequestError as exc:
        _log_transport_error(exc)
        raise ProviderUnavailable("LLM provider request failed") from exc
    except httpx.InvalidURL as exc:
        logger.warning("LLM provider request configuration failure phase=url_configuration")
        raise ProviderUnavailable("LLM provider request failed") from exc
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise _invalid_provider_response("provider_response_invalid_json", "LLM provider returned invalid JSON") from exc

    return _extract_text_content(body)
