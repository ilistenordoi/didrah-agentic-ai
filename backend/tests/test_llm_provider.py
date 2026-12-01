import json
import socket
import ssl

import httpx
import pytest
from pydantic import SecretStr, ValidationError

from app.core.config import Settings
from app.schemas.strategy import StrategyConsultationModelOutput
from app.services.llm_provider import APINEX_BASE_URL, InvalidProviderResponse, ProviderUnavailable, complete_json


def make_settings() -> Settings:
    return Settings(
        _env_file=None,
        database_url="postgresql+psycopg://unused",
        llm_api_key=SecretStr("sk-or-v1-test-secret"),
        llm_model="openrouter/free",
        llm_base_url="https://openrouter.ai/api/v1",
        llm_timeout_seconds=60,
    )


class FakeResponse:
    def __init__(self, status_code, body):
        self.status_code = status_code
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return None

    def iter_bytes(self, chunk_size):
        for offset in range(0, len(self.body), chunk_size):
            yield self.body[offset:offset + chunk_size]


class FakeClient:
    def __init__(self, *, response=None, transport_error=None):
        self.response = response
        self.transport_error = transport_error
        self.client_options = {}

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return None

    def stream(self, method, url, *, content, headers):
        self.request = {"method": method, "url": url, "content": content, "headers": headers}
        if self.transport_error is not None:
            raise self.transport_error
        return self.response


def install_fake_client(monkeypatch, client):
    def factory(**kwargs):
        client.client_options = kwargs
        return client

    monkeypatch.setattr("app.services.llm_provider.httpx.Client", factory)


@pytest.mark.parametrize(
    ("status", "code", "category", "message", "diagnostic"),
    [
        (400, "unsupported_parameter", "invalid_request_error",
         "response_format is unsupported; question=PRIVATE QUESTION", "provider rejected JSON response options"),
        (402, "insufficient_quota", "provider_error",
         "Insufficient credits; source=PRIVATE SOURCE", "provider reports a quota or billing restriction"),
        (401, "unauthorized", "auth_error", "authentication failed", "provider rejected authentication"),
        (403, "forbidden", "access_error", "access denied", "provider rejected access"),
        (404, "not_found", "request_error", "missing", "provider endpoint or model was not found"),
        (429, "rate_limit", "rate_limit_error", "rate limit", "provider rate limit reached"),
        (500, "server_error", "provider_error", "temporary", "provider or upstream model service failed"),
        (502, "bad_gateway", "provider_error", "temporary", "provider or upstream model service failed"),
        (503, "unavailable", "provider_error", "temporary", "provider or upstream model service failed"),
    ],
)
def test_http_provider_error_is_logged_safely_and_payload_is_unchanged(
    monkeypatch, caplog, status, code, category, message, diagnostic
):
    settings = make_settings()
    error_body = json.dumps({"error": {"code": code, "type": category, "message": message}}).encode()
    client = FakeClient(response=FakeResponse(status, error_body))
    install_fake_client(monkeypatch, client)
    question = "PRIVATE QUESTION"

    with pytest.raises(ProviderUnavailable, match="LLM provider request failed"):
        complete_json([{"role": "user", "content": question}], settings)

    assert client.client_options == {"timeout": 60, "trust_env": True}
    assert client.request["method"] == "POST"
    assert client.request["url"] == "https://openrouter.ai/api/v1/chat/completions"
    assert client.request["headers"]["Authorization"] == "Bearer sk-or-v1-test-secret"
    assert json.loads(client.request["content"]) == {
        "model": "openrouter/free",
        "messages": [{"role": "user", "content": question}],
        "temperature": 0.1,
        "max_tokens": 4096,
        "response_format": {"type": "json_object"},
    }
    assert f"status={status}" in caplog.text
    assert f"category={category}" in caplog.text
    assert f"code={code}" in caplog.text
    assert f"diagnostic={diagnostic}" in caplog.text
    assert "PRIVATE QUESTION" not in caplog.text
    assert "PRIVATE SOURCE" not in caplog.text
    assert "sk-or-v1-test-secret" not in caplog.text
    assert "Authorization" not in caplog.text
    assert "openrouter.ai" not in caplog.text


def test_openrouter_remains_the_default_provider():
    settings = make_settings()
    assert settings.llm_provider == "openrouter"


def _apinex_settings(*, api_key="sk-apx-test-secret", model="free/deepseek-v4.1-flash") -> Settings:
    return Settings(
        _env_file=None,
        database_url="postgresql+psycopg://unused",
        llm_api_key=SecretStr("sk-or-v1-openrouter-secret"),
        llm_model="openrouter/free",
        llm_base_url="https://openrouter.ai/api/v1",
        llm_provider="apinex",
        apinex_api_key=SecretStr(api_key) if api_key else None,
        apinex_model=model,
    )


def test_apinex_selection_uses_isolated_key_fixed_base_and_configured_model(monkeypatch):
    content = '{"ok": true}'
    client = FakeClient(response=FakeResponse(200, json.dumps({
        "choices": [{"message": {"content": content}}],
    }).encode()))
    install_fake_client(monkeypatch, client)

    assert complete_json([], _apinex_settings(model="free/gemini-3.8-flash")) == content
    assert client.request["url"] == f"{APINEX_BASE_URL}/chat/completions"
    assert client.request["headers"]["Authorization"] == "Bearer sk-apx-test-secret"
    payload = json.loads(client.request["content"])
    assert payload["model"] == "free/gemini-3.8-flash"
    assert payload["response_format"] == {"type": "json_object"}


def test_provider_response_format_falls_back_to_json_object_for_unverified_schema_routes(monkeypatch):
    cases = [
        (_apinex_settings(model="free/deepseek-v4.1-flash"), APINEX_BASE_URL),
        (make_settings(), "https://openrouter.ai/api/v1"),
    ]
    for settings, expected_base in cases:
        client = FakeClient(response=FakeResponse(200, json.dumps({
            "choices": [{"message": {"content": "{}"}}],
        }).encode()))
        install_fake_client(monkeypatch, client)
        assert complete_json([], settings) == "{}"
        payload = json.loads(client.request["content"])
        assert client.request["url"] == f"{expected_base}/chat/completions"
        assert payload["response_format"] == {"type": "json_object"}


def test_missing_apinex_key_does_not_fall_back_to_openrouter(monkeypatch):
    def unexpected_client(**kwargs):
        pytest.fail("no provider request should be made without the selected provider key")

    monkeypatch.setattr("app.services.llm_provider.httpx.Client", unexpected_client)
    with pytest.raises(ProviderUnavailable, match="LLM provider is not configured"):
        complete_json([], _apinex_settings(api_key=""))


def test_invalid_provider_selection_is_rejected_by_settings():
    with pytest.raises(ValidationError):
        Settings(_env_file=None, database_url="postgresql+psycopg://unused", llm_provider="unknown")


def test_apinex_rate_limit_is_safely_classified_without_openrouter_fallback(monkeypatch, caplog):
    error_body = json.dumps({"error": {
        "code": "rate_limit", "type": "rate_limit_error",
        "message": "private synthetic detail; APINEX credential sk-apx-test-secret",
    }}).encode()
    client = FakeClient(response=FakeResponse(429, error_body))
    install_fake_client(monkeypatch, client)

    with pytest.raises(ProviderUnavailable, match="LLM provider request failed"):
        complete_json([], _apinex_settings())

    assert client.request["url"] == f"{APINEX_BASE_URL}/chat/completions"
    assert json.loads(client.request["content"])["model"] == "free/deepseek-v4.1-flash"
    assert "status=429" in caplog.text
    assert "diagnostic=provider rate or quota limit reached" in caplog.text
    assert "sk-apx-test-secret" not in caplog.text
    assert "private synthetic detail" not in caplog.text
    assert "openrouter.ai" not in caplog.text


def test_apinex_timeout_returns_safely_without_retry_or_fallback(monkeypatch, caplog):
    client = FakeClient(transport_error=httpx.ReadTimeout("private timeout detail"))
    install_fake_client(monkeypatch, client)
    with pytest.raises(ProviderUnavailable, match="LLM provider request failed"):
        complete_json([], _apinex_settings())
    assert client.request["url"] == f"{APINEX_BASE_URL}/chat/completions"
    assert "phase=read_timeout" in caplog.text
    assert "private timeout detail" not in caplog.text
    assert "openrouter.ai" not in caplog.text


def test_apinex_json_response_validates_against_didrah_consultation_schema(monkeypatch):
    generated = {
        "strategic_assessment": "داده ساختگی یک مشاهده محدود را نشان می‌دهد.",
        "evidence_assessment": "نمونه ساختگی کوچک است و نتیجه قطعی نمی‌دهد.",
        "contradictions": [],
        "evidence_source_ids": ["synthetic-source-1"],
        "calculation_ids": [],
        "inferences": ["برای بررسی بیشتر، علت‌ها باید آزموده شوند."],
        "alternatives": [{
            "title": "بررسی بیشتر",
            "description": "داده بیشتری گردآوری شود.",
            "rationale": "سناریوی آزمون شواهد کافی برای نتیجه قطعی ندارد.",
            "cited_source_ids": ["synthetic-source-1"],
            "risks": ["زمان‌بر بودن بررسی"],
        }, {
            "title": "گردآوری نمونه تکمیلی",
            "description": "یک نمونه مستقل از پاسخ‌دهندگان گردآوری شود.",
            "rationale": "این راهکار اطلاعات تازه‌ای فراهم می‌کند.",
            "cited_source_ids": [],
            "cited_calculation_ids": [],
            "risks": ["به زمان بیشتری نیاز دارد."],
        }],
        "assumptions": ["مثال صرفاً ساختگی است."],
        "missing_information": ["داده واقعی در دسترس نیست."],
        "limitations": ["این خروجی نتیجه راهبردی قطعی نیست."],
    }
    client = FakeClient(response=FakeResponse(200, json.dumps({
        "choices": [{"message": {"content": json.dumps(generated, ensure_ascii=False)}}],
    }, ensure_ascii=False).encode()))
    install_fake_client(monkeypatch, client)

    raw = complete_json([], _apinex_settings())
    validated = StrategyConsultationModelOutput.model_validate(json.loads(raw))
    assert validated.evidence_source_ids == ["synthetic-source-1"]
    assert validated.alternatives[0].cited_source_ids == ["synthetic-source-1"]
    assert json.loads(client.request["content"])["response_format"] == {"type": "json_object"}


@pytest.mark.parametrize(
    ("error", "phase", "expected_class"),
    [
        (httpx.ConnectTimeout("sensitive exception text"), "connect_timeout", "ConnectTimeout"),
        (httpx.ReadTimeout("sensitive exception text"), "read_timeout", "ReadTimeout"),
        (httpx.WriteTimeout("sensitive exception text"), "write_timeout", "WriteTimeout"),
        (httpx.PoolTimeout("sensitive exception text"), "connection_pool_timeout", "PoolTimeout"),
        (httpx.ProxyError("sensitive exception text"), "proxy", "ProxyError"),
        (httpx.ConnectError("sensitive exception text"), "connect", "ConnectError"),
        (httpx.ReadError("sensitive exception text"), "read", "ReadError"),
        (httpx.WriteError("sensitive exception text"), "write", "WriteError"),
        (httpx.RemoteProtocolError("sensitive exception text"), "remote_protocol", "RemoteProtocolError"),
    ],
)
def test_transport_failures_are_classified_without_logging_exception_text(
    monkeypatch, caplog, error, phase, expected_class
):
    client = FakeClient(transport_error=error)
    install_fake_client(monkeypatch, client)
    with pytest.raises(ProviderUnavailable, match="LLM provider request failed"):
        complete_json([], make_settings())
    assert f"phase={phase}" in caplog.text
    assert f"exception={expected_class}" in caplog.text
    assert "sensitive exception text" not in caplog.text
    assert "openrouter.ai" not in caplog.text
    assert "sk-or-v1-test-secret" not in caplog.text


def test_connect_error_with_tls_cause_is_reported_as_tls(monkeypatch, caplog):
    error = httpx.ConnectError("sensitive exception text")
    error.__cause__ = ssl.SSLError("private tls details")
    client = FakeClient(transport_error=error)
    install_fake_client(monkeypatch, client)
    with pytest.raises(ProviderUnavailable):
        complete_json([], make_settings())
    assert "phase=tls exception=ConnectError" in caplog.text
    assert "private tls details" not in caplog.text


def test_connect_error_with_dns_cause_is_reported_as_dns(monkeypatch, caplog):
    error = httpx.ConnectError("sensitive exception text")
    error.__cause__ = socket.gaierror("private resolver details")
    client = FakeClient(transport_error=error)
    install_fake_client(monkeypatch, client)
    with pytest.raises(ProviderUnavailable):
        complete_json([], make_settings())
    assert "phase=dns exception=ConnectError" in caplog.text
    assert "private resolver details" not in caplog.text


def test_successful_httpx_response_uses_existing_openai_compatible_shape(monkeypatch):
    result = '{"ok": true}'
    response = FakeResponse(200, json.dumps({
        "choices": [{"message": {"content": result}}],
    }).encode())
    client = FakeClient(response=response)
    install_fake_client(monkeypatch, client)

    assert complete_json([], make_settings()) == result


def test_completion_metadata_is_logged_without_model_content(monkeypatch, caplog):
    caplog.set_level("INFO", logger="app.services.llm_provider")
    private_content = '{"private":"DO_NOT_LOG_RESPONSE"}'
    response = FakeResponse(200, json.dumps({
        "model": "provider/model-alias",
        "choices": [{"message": {"content": private_content}, "finish_reason": "length"}],
        "usage": {"prompt_tokens": 2345, "completion_tokens": 4096},
    }).encode())
    client = FakeClient(response=response)
    install_fake_client(monkeypatch, client)

    with pytest.raises(InvalidProviderResponse) as raised:
        complete_json([], make_settings())

    assert raised.value.category == "truncated_response"
    assert "model=openrouter/free" in caplog.text
    assert "finish_reason=length" in caplog.text
    assert "content_length=" in caplog.text
    assert "prompt_tokens=2345 completion_tokens=4096" in caplog.text
    assert "DO_NOT_LOG_RESPONSE" not in caplog.text
    assert "sk-or-v1-test-secret" not in caplog.text


@pytest.mark.parametrize(
    ("body", "category"),
    [
        (b"not-json", "provider_response_invalid_json"),
        (b"\xff\xfe", "provider_response_invalid_json"),
        (json.dumps([]).encode(), "provider_envelope_invalid"),
        (json.dumps({"choices": []}).encode(), "provider_envelope_missing_fields"),
        (json.dumps({"choices": [None]}).encode(), "provider_envelope_missing_fields"),
        (json.dumps({"choices": [{"message": {"content": None}}]}).encode(), "provider_content_missing"),
        (json.dumps({"choices": [{"message": {}}]}).encode(), "provider_content_missing"),
        (json.dumps({"choices": [{"message": {"content": {"unexpected": True}}}]}).encode(), "provider_content_not_text"),
        (json.dumps({"choices": [{"message": {"content": "  "}}]}).encode(), "empty_response"),
        (json.dumps({"choices": [{"message": {"content": [
            {"type": "text", "text": "partial"}, {"type": "image", "image_url": {}}
        ]}}]}).encode(), "provider_content_unsupported_format"),
        (json.dumps({"choices": [{"message": {"content": None, "reasoning": "private"}}]}).encode(), "reasoning_only_response"),
        (json.dumps({"choices": [{"message": {"content": None, "refusal": "private"}}]}).encode(), "provider_refusal"),
        (json.dumps({"choices": [{"message": {"content": "partial"}, "finish_reason": "length"}]}).encode(), "truncated_response"),
        (json.dumps({"choices": [{"message": {"content": "partial"}, "finish_reason": "content_filter"}]}).encode(), "provider_refusal"),
        (json.dumps({"choices": [{"message": {"content": "partial"}, "finish_reason": "error"}]}).encode(), "provider_reported_error"),
        (json.dumps({"choices": [{"message": {"content": None, "role": "assistant", "tool_calls": [{"id": "x"}]}}]}).encode(), "provider_tool_call_unexpected"),
        (json.dumps({"choices": [{"message": {"content": "{}", "role": "user"}}]}).encode(), "provider_message_invalid"),
        (json.dumps({"choices": [{"message": {"content": 7}}]}).encode(), "provider_content_not_text"),
        (json.dumps({"choices": [{"message": "unexpected"}]}).encode(), "provider_message_invalid"),
        (json.dumps({"error": {"message": "private error"}, "choices": []}).encode(), "provider_reported_error"),
        (json.dumps({"choices": [{"message": {"content": ""}, "error": {"message": "private"}}]}).encode(), "provider_reported_error"),
    ],
)
def test_provider_envelope_failures_have_safe_categories(monkeypatch, caplog, body, category):
    client = FakeClient(response=FakeResponse(200, body))
    install_fake_client(monkeypatch, client)
    with pytest.raises(InvalidProviderResponse):
        complete_json([], make_settings())
    assert f"category={category}" in caplog.text
    assert "sk-or-v1-test-secret" not in caplog.text
    assert "openrouter.ai" not in caplog.text


def test_provider_accepts_documented_string_content(monkeypatch):
    content = '{"ok": true}'
    response = FakeResponse(200, json.dumps({"choices": [{"message": {"content": content}}]}).encode())
    client = FakeClient(response=response)
    install_fake_client(monkeypatch, client)
    assert complete_json([], make_settings()) == content


def test_provider_rejects_undocumented_assistant_content_parts(monkeypatch):
    content = [{"type": "text", "text": '{"ok": true}'}]
    response = FakeResponse(200, json.dumps({"choices": [{"message": {"content": content}}]}).encode())
    client = FakeClient(response=response)
    install_fake_client(monkeypatch, client)
    with pytest.raises(InvalidProviderResponse) as raised:
        complete_json([], make_settings())
    assert raised.value.category == "provider_content_unsupported_format"


def test_non_text_content_logs_only_json_value_type(monkeypatch, caplog):
    response = FakeResponse(200, json.dumps({"choices": [{"message": {"content": {"private": "do not log"}}}]}).encode())
    client = FakeClient(response=response)
    install_fake_client(monkeypatch, client)
    with pytest.raises(InvalidProviderResponse) as raised:
        complete_json([], make_settings())
    assert raised.value.category == "provider_content_not_text"
    assert "category=provider_content_not_text content_type=dict" in caplog.text
    assert "private" not in caplog.text and "do not log" not in caplog.text


def test_oversized_provider_envelope_is_rejected_without_logging_body(monkeypatch, caplog):
    client = FakeClient(response=FakeResponse(200, b"x" * 1_000_001))
    install_fake_client(monkeypatch, client)
    with pytest.raises(InvalidProviderResponse) as raised:
        complete_json([], make_settings())
    assert raised.value.category == "provider_response_too_large"
    assert "xxxxxxxx" not in caplog.text
