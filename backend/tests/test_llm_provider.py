import json
import socket
import ssl

import httpx
import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.services.llm_provider import InvalidProviderResponse, ProviderUnavailable, complete_json


def make_settings() -> Settings:
    return Settings(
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
