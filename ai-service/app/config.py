from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    ai_service_name: str = "pulseops-ai-service"
    ai_service_env: str = "development"
    ai_service_port: int = 8000
    cors_origins: str = "http://localhost:4000,http://localhost:5173"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
