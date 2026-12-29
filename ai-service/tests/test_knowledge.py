import io
import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.actions import JavaScript
from reportlab.pdfgen.canvas import Canvas

os.environ["KNOWLEDGE_SECRET"] = uuid4().hex
os.environ["QDRANT_URL"] = "http://127.0.0.1:6333"
os.environ["COLLECTION_PREFIX"] = "unit_" + uuid4().hex

from app.main import app
from app.rag.chunking import chunks
from app.rag.embedding import provider
from app.rag.extraction import InvalidDocument, extract


@pytest.fixture(scope="module")
def model():
    return provider()


@pytest.mark.parametrize("text", [b"", b"\xff", b"\x00oops", b" " * 30, b"x" * 250001])
def test_invalid_text(text):
    with pytest.raises(InvalidDocument):
        extract(text, "txt")


def test_structure(model):
    text = "# Service\r\n## Triage\r\nCafé 世界\n```sh\n# a comment\nexit 1\n```"
    pages = extract(text.encode(), "md")
    version = uuid4()
    result = chunks(pages, "md", version, model.tokenizer)
    assert result == chunks(pages, "md", version, model.tokenizer)
    assert result[1]["heading"] == "Service / Triage"
    assert "Café 世界" in result[1]["content"] and "# a comment" in result[1]["content"]


def test_overlap(model):
    rows = chunks(
        [" ".join("word" + str(n) for n in range(650))], "txt", uuid4(), model.tokenizer
    )
    assert len(rows) > 5 and len({r["id"] for r in rows}) == len(rows)
    assert rows[-1]["content"].endswith("word649")
    assert all(len(model.tokenizer.encode(r["content"]).ids) <= 256 for r in rows)
    with pytest.raises(InvalidDocument):
        chunks(["hello"] * 257, "txt", uuid4(), model.tokenizer)


def test_pdf_pages(model):
    out = io.BytesIO()
    c = Canvas(out)
    for s in ["Release history", "Restore the previous release"]:
        c.drawString(25, 600, s)
        c.showPage()
    c.save()
    rows = chunks(extract(out.getvalue(), "pdf"), "pdf", uuid4(), model.tokenizer)
    assert [r["page"] for r in rows] == [1, 2]


@pytest.mark.parametrize(
    "kind", ["empty", "encrypted", "javascript", "broken", "too_many"]
)
def test_pdf_rejection(kind):
    writer = PdfWriter()
    for _ in range(61 if kind == "too_many" else 1):
        writer.add_blank_page(300, 300)
    if kind == "encrypted":
        writer.encrypt("test")
    if kind == "javascript":
        writer.add_open_action(JavaScript("app.alert('test')"))
    stream = io.BytesIO()
    writer.write(stream)
    with pytest.raises(InvalidDocument):
        extract(b"%PDF-no" if kind == "broken" else stream.getvalue(), "pdf")


def test_embeddings(model):
    v = model.embed(["unit test"])[0]
    assert len(v) == 384 and sum(x * x for x in v) == pytest.approx(1)
    with pytest.raises(InvalidDocument):
        model.embed(["a"] * 9)
    with pytest.raises(InvalidDocument):
        model.embed(["word " * 300])


def test_dimensions(model):
    model.dimension = 12
    try:
        with pytest.raises(RuntimeError):
            model.embed(["dimension"])
    finally:
        model.dimension = 384


def test_internal_auth():
    with TestClient(app) as c:
        assert c.get("/live").status_code == 200
        for secret in ["", "wrong"]:
            assert (
                c.post(
                    "/search", json={}, headers={"Authorization": "Bearer " + secret}
                ).status_code
                == 401
            )
        for payload in [
            {},
            {
                "workspaceId": str(uuid4()),
                "projectId": None,
                "environmentId": str(uuid4()),
            },
            {"url": "http://localhost", "path": "../../"},
        ]:
            response = c.post(
                "/index",
                headers={
                    "Authorization": "Bearer " + os.environ["KNOWLEDGE_SECRET"],
                    "x-request-id": str(uuid4()),
                },
                json=payload,
            )
            assert response.status_code == 422
            assert response.json() == {"error": "INVALID_REQUEST"}


def test_real_scopes_and_cleanup():
    import base64

    from app.config import settings

    assert settings.collection_prefix.startswith("unit_")
    headers = {
        "Authorization": "Bearer " + os.environ["KNOWLEDGE_SECRET"],
        "x-request-id": str(uuid4()),
    }
    with TestClient(app) as client:

        def post(route, body):
            r = client.post("/" + route, headers=headers, json=body)
            assert r.status_code == 200
            return r.json()

        workspace, other, project, environment = [str(uuid4()) for _ in range(4)]
        docs = []
        try:
            assert client.get("/ready").status_code == 200
            for w, p, e in [
                (workspace, None, None),
                (workspace, project, None),
                (workspace, project, environment),
                (workspace, str(uuid4()), None),
                (workspace, project, str(uuid4())),
                (other, None, None),
            ]:
                source = {
                    "workspaceId": w,
                    "projectId": p,
                    "environmentId": e,
                    "versionId": str(uuid4()),
                    "documentId": str(uuid4()),
                }
                docs.append(source)
                body = {
                    **source,
                    "kind": "txt",
                    "data": base64.b64encode(
                        b"How to restore a previous deployment"
                    ).decode(),
                }
                first = post("index", body)
                assert post("index", body)["chunks"] == first["chunks"]

            def find(p=None, e=None, threshold=0.2):
                return [
                    h["versionId"]
                    for h in post(
                        "search",
                        {
                            "workspaceId": workspace,
                            "projectId": p,
                            "environmentId": e,
                            "query": "Undo a release",
                            "versions": [d["versionId"] for d in docs],
                            "threshold": threshold,
                            "limit": 10,
                        },
                    )
                ]

            assert find() == [docs[0]["versionId"]]
            assert sorted(find(project)) == sorted(d["versionId"] for d in docs[:2])
            assert sorted(find(project, environment)) == sorted(
                d["versionId"] for d in docs[:3]
            )
            assert not find(project, environment, 1)
            for _ in range(2):
                post("remove", docs[0])
            assert not find()
        finally:
            v = app.state.vectors
            v.client.delete(v.path).raise_for_status()
