"""Isolated uvicorn entry point. No production fixture switch."""

import json
import os

from app import investigation as ai
from app.main import app

if os.environ.get("NODE_ENV") != "test" or not os.environ.get(
    "COLLECTION_PREFIX", ""
).startswith("browser_"):
    raise RuntimeError("Browser test only")


class Fixture:
    model = "fixture"

    interrupted = False

    def generate(self, prompt):
        if not Fixture.interrupted:
            Fixture.interrupted = True
            raise ai.Problem("TEMPORARY")
        evidence = json.loads(prompt.split("\n", 1)[1])
        by_kind = {i["kind"]: i["label"] for i in evidence}
        refs = [
            by_kind["ALERT_EVALUATION"],
            by_kind["TELEMETRY_AGGREGATE"],
            by_kind["KNOWLEDGE_CHUNK"],
        ]
        if "checkout" not in prompt or "workspaceId" in prompt:
            raise ai.Problem("INVALID_REPORT")
        return json.dumps(
            {
                "observations": refs,
                "hypotheses": [
                    {
                        "title": "Possible dependency failure",
                        "confidence": "LOW",
                        "explanation": "An upstream outage could explain these symptoms.",
                        "support": refs,
                        "contrary": [],
                        "missing": "Trace data",
                        "verify": "Inspect upstream health",
                    }
                ],
                "recommendations": [
                    {
                        "action": "Review traces",
                        "rationale": "Check the upstream hypothesis",
                        "priority": "MEDIUM",
                        "benefit": "Narrow the scope",
                        "risk": "Access to sensitive logs",
                        "support": refs,
                    }
                ],
                "missing": "Trace samples",
                "limitations": "Cause remains uncertain",
            }
        ), {}


ai.configured = Fixture
__all__ = ["app"]
