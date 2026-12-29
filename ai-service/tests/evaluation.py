import base64
import io
import os
import statistics
import time
from uuid import uuid4

from fastapi.testclient import TestClient
from reportlab.pdfgen.canvas import Canvas

os.environ["KNOWLEDGE_SECRET"] = uuid4().hex
os.environ["QDRANT_URL"] = "http://127.0.0.1:6333"
os.environ["COLLECTION_PREFIX"] = "eval_" + uuid4().hex
from app.config import settings
from app.main import app

cases = [
    (
        "md",
        "# PostgreSQL\n## Pool exhaustion\nWhen database connections run out, inspect pg_stat_activity and terminate idle transactions. Reduce pool size per replica.",
        "Why can’t my service obtain a SQL session?",
    ),
    (
        "txt",
        "Troubleshooting response time spikes. Investigate elevated API latency using slow endpoint traces and downstream timing percentiles.",
        "Requests are taking too long to finish",
    ),
    (
        "txt",
        "Payment incident report. Duplicate card charges affected checkout after a billing webhook was delivered twice. Enforce idempotency.",
        "Customers were billed twice for a purchase",
    ),
    (
        "pdf",
        "Deployment rollback procedure. Restore the previous release by reverting the container image tag and verify readiness.",
        "How can we undo a bad software rollout?",
    ),
    (
        "txt",
        "Authentication failures. A 401 response means the access token has expired or the JWT signature is invalid. Rotate signing keys carefully.",
        "Why are users unable to sign in with their credentials?",
    ),
]


def pdf(text):
    f = io.BytesIO()
    c = Canvas(f)
    c.drawString(20, 600, text)
    c.save()
    return f.getvalue()


def run():
    w = str(uuid4())
    times = []
    indexing = []
    embedding = []
    ranks = []
    count = 0
    with TestClient(app) as client:

        def post(route, body):
            result = client.post(
                "/" + route,
                json=body,
                headers={
                    "authorization": "Bearer " + os.environ["KNOWLEDGE_SECRET"],
                    "x-request-id": str(uuid4()),
                },
            )
            if result.status_code != 200:
                raise RuntimeError(result.status_code, result.text)
            return result.json()

        scope = {"workspaceId": w, "projectId": None, "environmentId": None}
        sources = []
        try:
            for i, (kind, text, _) in enumerate([*cases, cases[0]]):
                source = {
                    **scope,
                    "versionId": str(uuid4()),
                    "documentId": str(uuid4()),
                }
                if i == 5:
                    source["workspaceId"] = str(uuid4())
                sources.append(source)
                data = pdf(text) if kind == "pdf" else text.encode()
                start = time.perf_counter()
                response = post(
                    "index",
                    {**source, "kind": kind, "data": base64.b64encode(data).decode()},
                )
                indexing.append((time.perf_counter() - start) * 1000)
                embedding.append(response["embeddingMs"])
                count += len(response["chunks"])
                if kind == "pdf":
                    assert response["chunks"][0]["page"] == 1

            def search(query, threshold):
                return post(
                    "search",
                    {
                        **scope,
                        "versions": [s["versionId"] for s in sources],
                        "query": query,
                        "threshold": threshold,
                        "limit": 3,
                    },
                )

            for i, (_, _, query) in enumerate(cases):
                start = time.perf_counter()
                hits = search(query, 0.3)
                times.append((time.perf_counter() - start) * 1000)
                ids = [h["versionId"] for h in hits]
                assert sources[-1]["versionId"] not in ids
                target = sources[i]["versionId"]
                ranks.append(ids.index(target) + 1 if target in ids else None)
            unrelated = search("Which flowers attract butterflies in the garden?", 0.3)
            print(
                "ranks",
                ranks,
                "recall@3",
                sum(bool(r) for r in ranks) / 5,
                "mrr",
                sum(1 / r for r in ranks if r) / 5,
                "irrelevant hits",
                len(unrelated),
                "chunks",
                count,
                "median ms search/index/embed",
                list(map(statistics.median, [times, indexing, embedding])),
            )
            assert not unrelated
            assert sum(bool(r) for r in ranks) >= 3
        finally:
            if settings.collection_prefix.startswith("eval_"):
                vectors = app.state.vectors
                vectors.client.delete(vectors.path).raise_for_status()


if __name__ == "__main__":
    run()
