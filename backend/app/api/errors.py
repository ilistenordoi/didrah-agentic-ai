from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, SQLAlchemyError


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(HTTPException)
    async def http_error_handler(request: Request, exc: HTTPException) -> JSONResponse:
        del request
        detail = exc.detail if isinstance(exc.detail, str) else "Request failed"
        code = f"http_{exc.status_code}"
        if isinstance(exc.detail, dict) and exc.detail.get("code") == "readiness_blocked":
            code, detail = "readiness_blocked", exc.detail["message"]
        if exc.status_code == 409 and isinstance(exc.detail, dict) and exc.detail.get('code') in {'active_run_exists', 'newer_run_available'}:
            return JSONResponse(status_code=409, content=exc.detail)
        extra = {}
        if code == 'readiness_blocked' and 'blockedReason' in exc.detail:
            extra['blockedReason'] = exc.detail['blockedReason']
        return JSONResponse(
            status_code=exc.status_code,
            headers=exc.headers,
            content={"error": {"code": code, "message": detail}, **extra},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        del request
        details = [
            {"location": list(error["loc"]), "message": error["msg"], "type": error["type"]}
            for error in exc.errors()
        ]
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "validation_error",
                    "message": "Request validation failed",
                    "details": jsonable_encoder(details),
                }
            },
        )

    @app.exception_handler(IntegrityError)
    async def integrity_error_handler(request: Request, exc: IntegrityError) -> JSONResponse:
        del request, exc
        return JSONResponse(
            status_code=409,
            content={"error": {"code": "conflict", "message": "The requested change conflicts with stored data"}},
        )

    @app.exception_handler(SQLAlchemyError)
    async def database_error_handler(request: Request, exc: SQLAlchemyError) -> JSONResponse:
        del request, exc
        return JSONResponse(
            status_code=503,
            content={"error": {"code": "database_unavailable", "message": "Database operation failed"}},
        )
