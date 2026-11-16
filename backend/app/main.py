from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.errors import install_error_handlers
from app.api.routes import health, project_files, projects, evidence, data_analysis, question_calculation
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
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "Authorization"],
)
install_error_handlers(app)
app.include_router(health.router, prefix=settings.api_v1_prefix)
app.include_router(projects.router, prefix=settings.api_v1_prefix)
app.include_router(project_files.router, prefix=settings.api_v1_prefix)
app.include_router(evidence.router, prefix=settings.api_v1_prefix)
app.include_router(data_analysis.router, prefix=settings.api_v1_prefix)
app.include_router(question_calculation.router, prefix=settings.api_v1_prefix)
