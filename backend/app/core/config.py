from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = Field(min_length=1)
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    api_v1_prefix: str = "/api/v1"
    file_storage_dir: Path = Path("storage/uploads")
    max_upload_size_bytes: int = Field(default=10 * 1024 * 1024, gt=0)
    max_dataset_rows: int = Field(default=50_000, gt=0)
    max_dataset_columns: int = Field(default=200, gt=0)
    max_dataset_cells: int = Field(default=500_000, gt=0)
    max_document_pages: int = Field(default=100, gt=0)
    max_document_characters: int = Field(default=500_000, gt=0)
    max_pdf_page_stream_bytes: int = Field(default=8 * 1024 * 1024, gt=0)
    llm_provider: Literal["openrouter", "apinex"] = "openrouter"
    llm_api_key: SecretStr | None = None
    llm_base_url: str = "https://api.openai.com/v1"
    llm_model: str | None = None
    apinex_api_key: SecretStr | None = None
    apinex_model: str = Field(default="free/deepseek-v4.1-flash", min_length=1, max_length=200)
    llm_timeout_seconds: int = Field(default=45, ge=1, le=120)

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]
        local_frontend_origins = ("http://localhost:3000", "http://127.0.0.1:3000")
        if any(origin in origins for origin in local_frontend_origins):
            origins.extend(origin for origin in local_frontend_origins if origin not in origins)
        return origins


@lru_cache
def get_settings() -> Settings:
    return Settings()
