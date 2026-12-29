import base64
import secrets
import time
from contextlib import asynccontextmanager
from threading import BoundedSemaphore
from typing import Literal
from uuid import UUID, uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app import investigation as ai
from app.config import settings
from app.rag.chunking import CONFIG, chunks
from app.rag.embedding import provider
from app.rag.extraction import InvalidDocument, extract
from app.rag.vectors import Vectors


@asynccontextmanager
async def lifespan(app):
    app.state.vectors = Vectors(provider())
    try:
        yield
    finally:
        app.state.vectors.client.close()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
slots = BoundedSemaphore(2)


def failure(status, code):
    return JSONResponse({"error": code}, status_code=status)


@app.middleware("http")
async def guard(request: Request, call_next):
    correlation = str(uuid4())
    if request.url.path not in ["/health", "/live", "/ready"]:
        supplied = request.headers.get("authorization", "").encode()
        if not secrets.compare_digest(
            supplied,
            ("Bearer " + settings.knowledge_secret.get_secret_value()).encode(),
        ):
            return failure(401, "UNAUTHORIZED")
        try:
            correlation = str(UUID(request.headers.get("x-request-id", "")))
            size = int(request.headers.get("content-length", "-1"))
        except ValueError:
            return failure(400, "INVALID_REQUEST")
        if "transfer-encoding" in request.headers or not 0 <= size <= 2900000:
            return failure(413, "SIZE")
    try:
        response = await call_next(request)
    except Exception:  # noqa: BLE001 - never serialize customer data or driver errors
        response = failure(503, "PROCESSOR_UNAVAILABLE")
    response.headers["x-request-id"] = correlation
    return response


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return failure(422, "INVALID_REQUEST")


@app.exception_handler(InvalidDocument)
async def unsupported(request, exc):
    return failure(422, "UNSUPPORTED_CONTENT")


class Scope(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    workspaceId: UUID
    projectId: UUID | None
    environmentId: UUID | None

    @model_validator(mode="after")
    def valid(self):
        if self.environmentId and not self.projectId:
            raise ValueError()
        return self


class Source(Scope):
    documentId: UUID
    versionId: UUID


class Removal(Source):
    model: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_]{1,128}$")


class Upload(Source):
    data: str = Field(max_length=2796204)
    kind: Literal["pdf", "md", "txt"]


class Query(Scope):
    versions: list[UUID] = Field(min_length=1, max_length=200)
    query: str = Field(min_length=1, max_length=500)
    limit: int = Field(ge=1, le=30)
    threshold: float = Field(ge=0, le=1)


class Chunk(BaseModel):
    id: UUID
    heading: str | None
    page: int | None
    content: str
    checksum: str


class Indexed(BaseModel):
    model: str
    chunker: str
    chunks: list[Chunk]
    embeddingMs: float


class Hit(BaseModel):
    id: UUID
    documentId: UUID
    versionId: UUID
    score: float


@app.get("/live")
@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": settings.ai_service_name,
        "environment": settings.ai_service_env,
    }


@app.get("/ready")
def ready():
    app.state.vectors.ensure()
    return {"status": "ready"}


@app.post("/index", response_model=Indexed)
def index(doc: Upload):
    if not slots.acquire(False):
        return failure(503, "BUSY")
    try:
        vectors = app.state.vectors
        vectors.ensure()
        try:
            data = base64.b64decode(doc.data, validate=True)
        except ValueError:
            raise InvalidDocument() from None
        if len(data) > 2097152:
            raise InvalidDocument()
        rows = chunks(
            extract(data, doc.kind), doc.kind, doc.versionId, vectors.model.tokenizer
        )
        elapsed = 0
        start = time.monotonic()
        for i in range(0, len(rows), 8):
            if time.monotonic() - start > 40:
                raise TimeoutError()
            batch = rows[i : i + 8]
            before = time.perf_counter()
            embeddings = vectors.model.embed([c["content"] for c in batch])
            elapsed += (time.perf_counter() - before) * 1000
            vectors.upsert(doc.model_dump(exclude={"kind", "data"}), batch, embeddings)
        return {
            "model": vectors.model.identity,
            "chunker": CONFIG,
            "chunks": rows,
            "embeddingMs": elapsed,
        }
    finally:
        slots.release()


@app.post("/remove")
def remove(doc: Removal) -> dict[str, bool]:
    vectors = app.state.vectors
    vectors.ensure()
    vectors.remove(doc.model_dump(exclude={"model"}), doc.model)
    return {"removed": True}


@app.post("/search", response_model=list[Hit])
def search(q: Query):
    if not slots.acquire(False):
        return failure(503, "BUSY")
    try:
        return app.state.vectors.search(q)
    finally:
        slots.release()


@app.post("/availability")
def availability():
    provider = ai.configured()
    return {"enabled": bool(provider), "model": provider.model if provider else None}


@app.post("/investigate")
def investigate(package: ai.Package):
    provider = ai.configured()
    if not provider:
        return {"error": "DISABLED"}
    if not slots.acquire(blocking=False):
        return {"error": "TEMPORARY"}
    try:
        return ai.investigate(package, provider)
    except ai.Problem as exc:
        return {"error": exc.args[0]}
    finally:
        slots.release()
