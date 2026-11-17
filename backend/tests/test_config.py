import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import app


def test_local_cors_configuration_accepts_both_loopback_frontend_hosts():
    settings = Settings(
        _env_file=None,
        database_url="postgresql+psycopg://unused",
        cors_origins="http://localhost:3000",
    )
    assert settings.cors_origin_list == ["http://localhost:3000", "http://127.0.0.1:3000"]


def test_custom_cors_origins_do_not_gain_local_origins_implicitly():
    settings = Settings(
        _env_file=None,
        database_url="postgresql+psycopg://unused",
        cors_origins="https://didrah.example",
    )
    assert settings.cors_origin_list == ["https://didrah.example"]


@pytest.mark.parametrize("origin", ["http://localhost:3000", "http://127.0.0.1:3000"])
def test_local_preflight_is_allowed_for_either_frontend_hostname(origin):
    with TestClient(app) as client:
        response = client.options(
            "/api/v1/projects",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "accept",
            },
        )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
