"""Text embeddings for the retrieval index.

Nothing in the pipeline talks to a model library directly: it asks this module
for an embedder. That keeps one code path for every machine, because BGE-M3 and
the deterministic local embedder expose the same three attributes
(``name``, ``dimension``, ``embed_documents`` / ``embed_query``).

``EMBEDDING_BACKEND`` selects one:

* ``auto``    BGE-M3 when ``langchain_huggingface`` imports, otherwise hashing
              (the default)
* ``bge-m3``  BGE-M3 (BAAI/bge-m3, 1024-d), raises when it cannot be built
* ``hashing`` the deterministic embedder below; downloads nothing

BGE-M3 is the documented Phase-1 choice (tracker T6). The hashing embedder
exists so "upload -> chunks -> vectors -> retrieval" can be run and demonstrated
on a machine without a 2 GB model download; the two are interchangeable at the
``get_embedder()`` boundary and the vector backend stores whichever it is given.
"""

from __future__ import annotations

import hashlib
import math
import os
import re
from functools import lru_cache
from typing import Any, Sequence

DEFAULT_BGE_MODEL = "BAAI/bge-m3"
HASHING_DIMENSION = 512
_WORD_RE = re.compile(r"[a-z0-9\u0600-\u06FF]+")


def _clean(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip().lower()


# ---------------------------------------------------------------------------
# Hashing embedder: no model, no download, deterministic across machines
# ---------------------------------------------------------------------------
def _tokens(text: str) -> list[tuple[str, float]]:
    """Words plus 4-character grams, so 'delivery' still meets 'deliveries'."""
    words = _WORD_RE.findall((text or "").lower())
    tokens: list[tuple[str, float]] = []
    for word in words:
        if len(word) < 2:
            continue
        tokens.append((f"w:{word}", 1.0))
        if len(word) > 4:
            for start in range(len(word) - 3):
                tokens.append((f"g:{word[start:start + 4]}", 0.35))
    return tokens


class HashingEmbedder:
    """Signed feature hashing: fast, deterministic, and good enough to prove the
    pipeline. Lexical rather than semantic, so it is the fallback, not the goal."""

    name = "hashing"

    def __init__(self, dimension: int = HASHING_DIMENSION) -> None:
        self.dimension = int(dimension)

    def _vector(self, text: str) -> list[float]:
        counts: dict[str, float] = {}
        for token, weight in _tokens(text):
            counts[token] = counts.get(token, 0.0) + weight
        vector = [0.0] * self.dimension
        for token, weight in counts.items():
            digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
            bucket = int.from_bytes(digest[:4], "little") % self.dimension
            sign = 1.0 if digest[4] & 1 else -1.0
            vector[bucket] += sign * (1.0 + math.log(1.0 + weight))
        norm = math.sqrt(sum(value * value for value in vector))
        if norm:
            vector = [value / norm for value in vector]
        return vector

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        return [self._vector(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vector(text)


# ---------------------------------------------------------------------------
# BGE-M3 embedder (the tracker's choice), through LangChain
# ---------------------------------------------------------------------------
class BgeM3Embedder:
    name = "bge-m3"

    def __init__(self, model_name: str = DEFAULT_BGE_MODEL) -> None:
        from langchain_huggingface import HuggingFaceEmbeddings  # noqa: PLC0415

        self.model_name = model_name
        self._model = HuggingFaceEmbeddings(model_name=model_name)
        self._dimension: int | None = None

    @property
    def dimension(self) -> int:
        if self._dimension is None:
            self._dimension = len(self._model.embed_query("dimension probe"))
        return self._dimension

    def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        return [list(map(float, vector)) for vector in self._model.embed_documents(list(texts))]

    def embed_query(self, text: str) -> list[float]:
        return list(map(float, self._model.embed_query(text)))


def _bge_importable() -> bool:
    try:
        import langchain_huggingface  # noqa: F401,PLC0415
    except Exception:  # noqa: BLE001 - any import problem means "not installed"
        return False
    return True


@lru_cache(maxsize=4)
def get_embedder(backend: str | None = None) -> Any:
    """The embedder this deployment should use (cached per backend name)."""
    choice = (backend or _clean("EMBEDDING_BACKEND", "auto")).strip().lower()
    if choice in ("bge", "bge-m3", "bgem3"):
        return BgeM3Embedder()
    if choice in ("hashing", "local", "lexical"):
        return HashingEmbedder()
    # auto
    if _bge_importable():
        try:
            return BgeM3Embedder()
        except Exception:  # noqa: BLE001 - fall back rather than fail the upload
            return HashingEmbedder()
    return HashingEmbedder()


# ---------------------------------------------------------------------------
# Week-1 helpers, kept so rag/ingest.py and rag/pipeline.py keep working
# ---------------------------------------------------------------------------
def create_embedding_model(model_name: str = DEFAULT_BGE_MODEL):
    from langchain_huggingface import HuggingFaceEmbeddings  # noqa: PLC0415

    return HuggingFaceEmbeddings(model_name=model_name)


def create_embeddings(splits, embedding) -> list[list[float]]:
    texts = [doc.page_content for doc in splits]
    vectors = embedding.embed_documents(texts)
    if not (len(splits) == len(texts) == len(vectors)):
        raise ValueError(
            f"Embedding mismatch: splits={len(splits)}, texts={len(texts)}, "
            f"vectors={len(vectors)}"
        )
    return vectors
