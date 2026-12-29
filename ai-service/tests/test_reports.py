import json
import os
from uuid import uuid4

import pytest

os.environ.setdefault("KNOWLEDGE_SECRET", uuid4().hex)
from tests.investigation_eval import Fixture, ai, evaluate


def package():
    return ai.Package(
        model="fixture",
        evidence=[ai.Item(label="E1", kind="HEALTH_CHECK_RESULT", value="timeout")],
    )


def test_cases():
    results = evaluate()
    assert len(results) == 10 and all(r["valid"] and r["matched"] for r in results)


@pytest.mark.parametrize(
    "patch",
    [
        None,
        {"tool": "resolve"},
        {"observations": ["E9"]},
        {"missing": "<script>"},
        {"limitations": "Bearer secret"},
        {"limitations": "Confirmed outage"},
        {"limitations": "Failed 50 calls"},
        {"hypotheses": [{}]},
    ],
)
def test_rejection(patch):
    f = Fixture("timeout")
    raw, _ = f.generate("")
    f.generate = lambda _: (
        "bad" if patch is None else json.dumps({**json.loads(raw), **patch}),
        {},
    )
    with pytest.raises(ai.Problem, match="INVALID_REPORT"):
        ai.investigate(package(), f)


def test_budget(monkeypatch):
    monkeypatch.setattr(ai.settings, "ai_max_input_tokens", 1000)
    with pytest.raises(ai.Problem, match="INPUT_LIMIT"):
        ai.investigate(package(), Fixture("timeout"))


def test_disabled(monkeypatch):
    monkeypatch.setattr(ai.settings, "gemini_api_key", None)
    assert ai.configured() is None


@pytest.mark.parametrize(
    "status,expected",
    [
        (429, "RATE_LIMIT"),
        (408, "TEMPORARY"),
        (503, "TEMPORARY"),
        (403, "PROVIDER_REJECTED"),
    ],
)
def test_errors(status, expected):
    assert ai.classify(status) == expected


@pytest.mark.parametrize("mode", ["ok", "timeout", "quota", "tool"])
def test_official_client_transport(monkeypatch, mode):
    import httpx
    from pydantic import SecretStr

    real = ai.genai.Client
    monkeypatch.setattr(ai.settings, "gemini_api_key", SecretStr("fixture-only"))
    calls = []

    def handle(req):
        calls.append(req.method)
        if req.method == "GET":
            return httpx.Response(
                200, json={"supportedGenerationMethods": ["generateContent"]}
            )
        if mode == "timeout":
            raise httpx.ReadTimeout("private")
        if mode == "quota":
            return httpx.Response(
                429, json={"error": {"code": 429, "message": "private"}}
            )
        body = json.loads(req.content)
        assert "tools" not in body and "systemInstruction" in body
        assert body["generationConfig"]["responseMimeType"] == "application/json"
        part = (
            {"text": Fixture("timeout").generate("")[0]}
            if mode == "ok"
            else {"functionCall": {"name": "resolve", "args": {}}}
        )
        return httpx.Response(
            200,
            json={
                "candidates": [{"content": {"role": "model", "parts": [part]}}],
                "usageMetadata": {
                    "promptTokenCount": 33,
                    "candidatesTokenCount": 22,
                    "totalTokenCount": 55,
                },
            },
        )

    def factory(api_key, http_options):
        http_options.httpx_client = httpx.Client(transport=httpx.MockTransport(handle))
        return real(api_key=api_key, http_options=http_options)

    monkeypatch.setattr(ai.genai, "Client", factory)
    provider = ai.Gemini()
    p = package()
    p.model = provider.model
    if mode == "ok":
        assert ai.investigate(p, provider)["tokens"] == 55
    else:
        with pytest.raises(
            ai.Problem,
            match={
                "tool": "INVALID_REPORT",
                "timeout": "TEMPORARY",
                "quota": "RATE_LIMIT",
            }[mode],
        ):
            ai.investigate(p, provider)
    assert calls == ["GET", "POST"]
