from pydantic import AnyHttpUrl, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    ai_service_name: str = "pulseops-ai-service"
    ai_service_env: str = "development"
    ai_service_port: int = 8000
    knowledge_secret: SecretStr = Field(min_length=32)
    qdrant_url: AnyHttpUrl = "http://127.0.0.1:6333"
    qdrant_key: SecretStr | None = None
    collection_prefix: str = Field(default="pulseops", pattern=r"^[a-zA-Z0-9_]{1,50}$")
    model_dir: str = ".models"
    embedding_provider: str = Field(default="minilm", pattern="^minilm$")
    chunk_tokens: int = Field(default=220, ge=96, le=254)
    overlap_tokens: int = Field(default=32, ge=0, le=64)

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )


settings = Settings()
