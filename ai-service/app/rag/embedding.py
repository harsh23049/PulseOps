from pathlib import Path
from typing import Protocol

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

from app.config import settings
from app.rag.extraction import InvalidDocument

REVISION = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"


class Provider(Protocol):
    identity: str
    dimension: int
    tokenizer: Tokenizer

    def embed(self, texts: list[str]) -> list[list[float]]: ...


class MiniLM:
    dimension = 384
    identity = "minilm_" + REVISION + "_mean1"

    def __init__(self):
        path = Path(settings.model_dir)
        self.tokenizer = Tokenizer.from_file(str(path / "tokenizer.json"))
        self.tokenizer.no_truncation()
        self.tokenizer.no_padding()
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.inter_op_num_threads = 1
        self.session = ort.InferenceSession(
            str(path / "model.onnx"), options, providers=["CPUExecutionProvider"]
        )

    def embed(self, texts):
        if not 1 <= len(texts) <= 8:
            raise InvalidDocument()
        ids = [self.tokenizer.encode(text).ids for text in texts]
        width = max(map(len, ids))
        if width > 256:
            raise InvalidDocument()
        data = np.array([row + [0] * (width - len(row)) for row in ids], dtype=np.int64)
        mask = (data != 0).astype(np.int64)
        output = self.session.run(
            None,
            {
                "input_ids": data,
                "attention_mask": mask,
                "token_type_ids": np.zeros_like(data),
            },
        )[0]
        pooled = (output * mask[:, :, None]).sum(axis=1)
        norms = np.linalg.norm(pooled, axis=1, keepdims=True)
        if (
            pooled.shape != (len(texts), self.dimension)
            or not np.isfinite(pooled).all()
            or not (norms > 0).all()
        ):
            raise RuntimeError()
        return (pooled / norms).tolist()


def provider() -> Provider:
    return {"minilm": MiniLM}[settings.embedding_provider]()
