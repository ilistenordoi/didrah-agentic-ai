from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.errors import install_error_handlers
from app.api.routes import health, project_files, projects, evidence, data_analysis, question_calculation, questions, workspace
from app.core.config import get_settings

settings = get_settings()
app = FastAPI(
    title="Didrah API",
    description="Backend foundation for the Didrah strategic decision support workspace.",
    version="0.1.0",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)
install_error_handlers(app)
app.include_router(health.router, prefix=settings.api_v1_prefix)
app.include_router(projects.router, prefix=settings.api_v1_prefix)
app.include_router(project_files.router, prefix=settings.api_v1_prefix)
app.include_router(evidence.router, prefix=settings.api_v1_prefix)
app.include_router(data_analysis.router, prefix=settings.api_v1_prefix)
app.include_router(question_calculation.router, prefix=settings.api_v1_prefix)
app.include_router(questions.router, prefix=settings.api_v1_prefix)
app.include_router(workspace.router, prefix=settings.api_v1_prefix)

from app.api.routes import analysis_runs
app.include_router(analysis_runs.router, prefix=settings.api_v1_prefix)


@app.middleware("http")
async def access_boundary(request, call_next):
    from fastapi import HTTPException
    from fastapi.responses import JSONResponse
    from app.core.access import authenticate
    from app.core.principal import current_access
    if request.url.path == settings.api_v1_prefix + "/health" or request.method == "OPTIONS":
        return await call_next(request)
    try:
        access = authenticate(request, settings)
    except HTTPException as exc:
        origin = request.headers.get('origin')
        cors_headers = {'Access-Control-Allow-Origin': origin, 'Vary': 'Origin'} if origin in settings.cors_origin_list else {}
        return JSONResponse(status_code=exc.status_code, headers=cors_headers,
                            content={"error": {"code": "access_denied", "message": exc.detail}})
    token = current_access.set(access)
    try:
        return await call_next(request)
    finally:
        current_access.reset(token)

from app.api.routes import intelligence
app.include_router(intelligence.router, prefix=settings.api_v1_prefix)

from app.api.routes import readiness
app.include_router(readiness.router, prefix=settings.api_v1_prefix)
