import pytest
from pydantic import ValidationError

from app.config import Settings


@pytest.mark.parametrize(
    "override",
    [
        {"qdrant_key": None},
        {"ai_provider": "fixture"},
        {"qdrant_url": "http://external.invalid"},
        {"ai_investigation_enabled": True, "gemini_api_key": None},
    ],
)
def test_production_configuration(override):
    params = {
        "ai_service_env": "production",
        "qdrant_url": "http://qdrant:6333",
        "qdrant_key": "fixture",
        "knowledge_secret": "x" * 32,
        "ai_investigation_enabled": False,
        "ai_provider": "gemini",
    }
    assert Settings(**params).ai_service_env == "production"
    with pytest.raises(ValidationError):
        Settings(**(params | override))
