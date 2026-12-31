from pydantic import AnyHttpUrl, Field, SecretStr, model_validator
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

    ai_provider: str = "gemini"
    ai_investigation_enabled: bool = False
    gemini_api_key: SecretStr | None = None
    gemini_model: str = Field(default="gemini-3.6-flash", pattern=r"^[a-z0-9.-]{1,80}$")
    ai_request_timeout: int = Field(default=30, ge=1, le=45)
    ai_max_input_tokens: int = Field(default=16384, ge=1000, le=32000)
    ai_max_output_tokens: int = Field(default=2048, ge=256, le=4096)

    @model_validator(mode="after")
    def production(self):
        if self.ai_service_env == "production" and (
            not self.qdrant_key
            or not self.qdrant_key.get_secret_value()
            or self.ai_provider != "gemini"
            or (self.ai_investigation_enabled and not self.gemini_api_key)
            or (
                self.qdrant_url.scheme != "https"
                and str(self.qdrant_url) != "http://qdrant:6333/"
            )
        ):
            raise ValueError("Unsafe processor configuration")
        return self

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )


settings = Settings()
