import asyncio

from httpx import ASGITransport, AsyncClient

from app.main import app


async def request(method: str, url: str, **kwargs):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.request(method, url, **kwargs)


def test_health_reports_api_process_health() -> None:
    response = asyncio.run(request("GET", "/api/v1/health"))

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "didrah-api"}


def test_invalid_project_payload_returns_structured_validation_error() -> None:
    response = asyncio.run(request("POST", "/api/v1/projects", json={"issueDescription": "   "}))

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
    assert response.json()["error"]["details"]


def test_cors_allows_local_frontend_origin() -> None:
    response = asyncio.run(
        request(
            "OPTIONS",
            "/api/v1/projects",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "GET",
            },
        )
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
