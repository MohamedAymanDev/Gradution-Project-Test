"""The one index the retriever searches.

Week 1 built the vector store from ``data/knowledge_bases`` only (``rag/ingest.py``),
so a document uploaded through ``POST /documents/upload`` was stored and shown in
the UI but never chunked or embedded: it stayed invisible to retrieval. This
module is the shared index both writers use and the retriever reads:

* ``origin="knowledge_base"`` - chunks produced by ``rag/ingest.py``
* ``origin="upload"``         - chunks produced by
  ``backend/app/services/ingestion.py`` right after an upload

Two interchangeable backends, chosen by ``VECTOR_BACKEND`` (``auto`` | ``qdrant``
| ``local``):

* ``qdrant``  qdrant-client, one collection per domain (``<domain>_collection``),
  the Phase-1 choice in the tracker. Runs embedded from a local path, or against
  ``QDRANT_URL`` when a server is up (docker compose).
* ``local``   a numpy cosine index persisted next to the app as
  ``<domain>.npz`` + ``<domain>.json``. No server and no extra package: what the
  app falls back to on a machine where Qdrant is not installed yet.

Both store the same payload and apply the same metadata filter, so the
permission rule (``classification_level <= clearance``) behaves identically on
either backend, and a document re-indexed on one can be rebuilt on the other.
"""

from __future__ import annotations

import json
import os
import uuid
from pathlib import Path
from typing import Any, Iterable

DOMAINS: tuple[str, ...] = ("company", "finance", "hr")
DEFAULT_LOCAL_PATH = "data/vector_store_local"
DEFAULT_QDRANT_PATH = "data/vector_store"
COLLECTION_SUFFIX = "_collection"


def chunk_point_id(document_id: str, chunk_index: int) -> str:
    """Stable point id, so re-indexing a document replaces its chunks instead of
    duplicating them."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"agentica:{document_id}:{chunk_index}"))


def _as_hit(score: float, text: str, metadata: dict[str, Any]) -> dict[str, Any]:
    hit: dict[str, Any] = {"score": float(score), "text": text}
    hit.update(metadata or {})
    return hit


class BaseIndex:
    name = "base"

    def upsert(self, chunks: list[dict[str, Any]]) -> int:
        raise NotImplementedError

    def search(
        self,
        vector: list[float],
        k: int = 10,
        domain: str | None = None,
        max_classification_level: int | None = None,
        doc_ids: Iterable[str] | None = None,
    ) -> list[dict[str, Any]]:
        raise NotImplementedError

    def delete_document(self, document_id: str) -> int:
        raise NotImplementedError

    def chunks_for_document(self, document_id: str) -> list[dict[str, Any]]:
        raise NotImplementedError

    def count(self) -> int:
        raise NotImplementedError

    def stats(self) -> dict[str, Any]:
        raise NotImplementedError


# ---------------------------------------------------------------------------
# Qdrant backend
# ---------------------------------------------------------------------------
class QdrantIndex(BaseIndex):
    name = "qdrant"

    def __init__(self, path: str | None = None, url: str | None = None) -> None:
        from qdrant_client import QdrantClient  # noqa: PLC0415

        self.url = url or os.getenv("QDRANT_URL", "").strip()
        self.path = path or DEFAULT_QDRANT_PATH
        if self.url:
            self.client = QdrantClient(url=self.url)
        else:
            Path(self.path).mkdir(parents=True, exist_ok=True)
            self.client = QdrantClient(path=self.path)

    # -- internals ---------------------------------------------------------
    def _collection(self, domain: str) -> str:
        return f"{domain}{COLLECTION_SUFFIX}"

    def _ensure(self, domain: str, dimension: int) -> None:
        from qdrant_client.models import Distance, VectorParams  # noqa: PLC0415

        name = self._collection(domain)
        if not self.client.collection_exists(name):
            self.client.create_collection(
                collection_name=name,
                vectors_config=VectorParams(size=int(dimension), distance=Distance.COSINE),
            )

    @staticmethod
    def _filter(max_classification_level: int | None, doc_ids: Iterable[str] | None):
        from qdrant_client.models import FieldCondition, Filter, MatchAny, Range  # noqa: PLC0415

        must: list[Any] = []
        if max_classification_level is not None:
            must.append(FieldCondition(
                key="metadata.classification_level",
                range=Range(lte=int(max_classification_level)),
            ))
        ids = [str(item) for item in (doc_ids or []) if item]
        if ids:
            must.append(FieldCondition(key="metadata.doc_id", match=MatchAny(any=ids)))
        return Filter(must=must) if must else None

    # -- API ---------------------------------------------------------------
    def upsert(self, chunks: list[dict[str, Any]]) -> int:
        from qdrant_client.models import PointStruct  # noqa: PLC0415

        written = 0
        by_domain: dict[str, list[dict[str, Any]]] = {}
        for chunk in chunks:
            domain = str(chunk.get("metadata", {}).get("domain") or "company")
            by_domain.setdefault(domain, []).append(chunk)
        for domain, items in by_domain.items():
            dimension = len(items[0]["vector"])
            self._ensure(domain, dimension)
            points = [
                PointStruct(
                    id=chunk.get("id") or chunk_point_id(
                        str(chunk["metadata"].get("doc_id")), int(chunk["metadata"].get("chunk_id", 0))
                    ),
                    vector=list(chunk["vector"]),
                    payload={"page_content": chunk["text"], "metadata": chunk.get("metadata", {})},
                )
                for chunk in items
            ]
            self.client.upsert(collection_name=self._collection(domain), points=points)
            written += len(points)
        return written

    def search(
        self,
        vector: list[float],
        k: int = 10,
        domain: str | None = None,
        max_classification_level: int | None = None,
        doc_ids: Iterable[str] | None = None,
    ) -> list[dict[str, Any]]:
        query_filter = self._filter(max_classification_level, doc_ids)
        domains = [domain] if domain in DOMAINS else list(DOMAINS)
        hits: list[dict[str, Any]] = []
        for item in domains:
            name = self._collection(item)
            if not self.client.collection_exists(name):
                continue
            response = self.client.query_points(
                collection_name=name, query=list(vector), limit=k,
                query_filter=query_filter, with_payload=True,
            )
            for point in response.points:
                payload = point.payload or {}
                hits.append(_as_hit(point.score, payload.get("page_content", ""),
                                    payload.get("metadata", {})))
        hits.sort(key=lambda hit: hit["score"], reverse=True)
        return hits[:k]

    def delete_document(self, document_id: str) -> int:
        from qdrant_client.models import (  # noqa: PLC0415
            FieldCondition,
            Filter,
            FilterSelector,
            MatchValue,
        )

        removed = 0
        selector = FilterSelector(filter=Filter(must=[
            FieldCondition(key="metadata.doc_id", match=MatchValue(value=str(document_id)))
        ]))
        for domain in DOMAINS:
            name = self._collection(domain)
            if not self.client.collection_exists(name):
                continue
            before = self.client.count(collection_name=name, exact=True).count
            self.client.delete(collection_name=name, points_selector=selector)
            removed += max(0, before - self.client.count(collection_name=name, exact=True).count)
        return removed

    def chunks_for_document(self, document_id: str) -> list[dict[str, Any]]:
        from qdrant_client.models import FieldCondition, Filter, MatchValue  # noqa: PLC0415

        selector = Filter(must=[
            FieldCondition(key="metadata.doc_id", match=MatchValue(value=str(document_id)))
        ])
        chunks: list[dict[str, Any]] = []
        for domain in DOMAINS:
            name = self._collection(domain)
            if not self.client.collection_exists(name):
                continue
            points, _ = self.client.scroll(
                collection_name=name, scroll_filter=selector, limit=500, with_payload=True,
            )
            for point in points:
                payload = point.payload or {}
                metadata = payload.get("metadata", {}) or {}
                chunks.append({
                    "chunk_id": int(metadata.get("chunk_id", 0)),
                    "text": payload.get("page_content", ""),
                    "domain": metadata.get("domain"),
                    "classification_level": metadata.get("classification_level"),
                    "origin": metadata.get("origin"),
                })
        chunks.sort(key=lambda chunk: chunk["chunk_id"])
        return chunks

    def count(self) -> int:
        total = 0
        for domain in DOMAINS:
            name = self._collection(domain)
            if self.client.collection_exists(name):
                total += self.client.count(collection_name=name, exact=True).count
        return total

    def stats(self) -> dict[str, Any]:
        by_domain = {}
        for domain in DOMAINS:
            name = self._collection(domain)
            by_domain[domain] = (
                self.client.count(collection_name=name, exact=True).count
                if self.client.collection_exists(name) else 0
            )
        return {"backend": self.name, "location": self.url or self.path,
                "chunks": sum(by_domain.values()), "by_domain": by_domain}


# ---------------------------------------------------------------------------
# Local (numpy) backend
# ---------------------------------------------------------------------------
class LocalIndex(BaseIndex):
    """Cosine index on disk. Small, dependency-free, and enough for Phase 1 data
    volumes; swap in Qdrant by setting VECTOR_BACKEND=qdrant."""

    name = "local"

    def __init__(self, path: str | None = None) -> None:
        self.path = Path(path or DEFAULT_LOCAL_PATH)
        self.path.mkdir(parents=True, exist_ok=True)
        self._cache: dict[str, dict[str, Any]] = {}

    def _files(self, domain: str) -> tuple[Path, Path]:
        return self.path / f"{domain}.npz", self.path / f"{domain}.json"

    def _bucket(self, domain: str) -> dict[str, Any]:
        if domain in self._cache:
            return self._cache[domain]
        npz_path, json_path = self._files(domain)
        bucket: dict[str, Any] = {"ids": [], "vectors": None, "texts": [], "metadatas": []}
        if npz_path.exists() and json_path.exists():
            import numpy as np  # noqa: PLC0415

            payload = json.loads(json_path.read_text(encoding="utf-8"))
            bucket["ids"] = payload.get("ids", [])
            bucket["texts"] = payload.get("texts", [])
            bucket["metadatas"] = payload.get("metadatas", [])
            bucket["vectors"] = np.load(npz_path)["vectors"]
        self._cache[domain] = bucket
        return bucket

    def _flush(self, domain: str) -> None:
        import numpy as np  # noqa: PLC0415

        bucket = self._cache[domain]
        npz_path, json_path = self._files(domain)
        vectors = bucket["vectors"]
        if vectors is None:
            vectors = np.zeros((0, 0), dtype="float32")
        np.savez(npz_path, vectors=vectors)
        json_path.write_text(json.dumps({
            "ids": bucket["ids"], "texts": bucket["texts"], "metadatas": bucket["metadatas"],
        }), encoding="utf-8")

    def upsert(self, chunks: list[dict[str, Any]]) -> int:
        import numpy as np  # noqa: PLC0415

        written = 0
        by_domain: dict[str, list[dict[str, Any]]] = {}
        for chunk in chunks:
            domain = str(chunk.get("metadata", {}).get("domain") or "company")
            by_domain.setdefault(domain, []).append(chunk)
        for domain, items in by_domain.items():
            bucket = self._bucket(domain)
            ids = list(bucket["ids"])
            texts = list(bucket["texts"])
            metadatas = list(bucket["metadatas"])
            vectors = bucket["vectors"]
            matrix = np.zeros((0, 0), dtype="float32") if vectors is None else np.array(vectors)
            for chunk in items:
                point_id = chunk.get("id") or chunk_point_id(
                    str(chunk["metadata"].get("doc_id")), int(chunk["metadata"].get("chunk_id", 0))
                )
                vector = np.asarray(chunk["vector"], dtype="float32")
                if point_id in ids:
                    position = ids.index(point_id)
                    matrix[position] = vector
                    texts[position] = chunk["text"]
                    metadatas[position] = chunk.get("metadata", {})
                else:
                    if matrix.size == 0:
                        matrix = vector.reshape(1, -1)
                    else:
                        matrix = np.vstack([matrix, vector.reshape(1, -1)])
                    ids.append(point_id)
                    texts.append(chunk["text"])
                    metadatas.append(chunk.get("metadata", {}))
                written += 1
            bucket.update({"ids": ids, "texts": texts, "metadatas": metadatas, "vectors": matrix})
            self._flush(domain)
        return written

    def search(
        self,
        vector: list[float],
        k: int = 10,
        domain: str | None = None,
        max_classification_level: int | None = None,
        doc_ids: Iterable[str] | None = None,
    ) -> list[dict[str, Any]]:
        import numpy as np  # noqa: PLC0415

        wanted_ids = {str(item) for item in (doc_ids or []) if item}
        query = np.asarray(vector, dtype="float32")
        norm = float(np.linalg.norm(query))
        if norm:
            query = query / norm
        domains = [domain] if domain in DOMAINS else list(DOMAINS)
        hits: list[dict[str, Any]] = []
        for item in domains:
            bucket = self._bucket(item)
            matrix = bucket["vectors"]
            if matrix is None or getattr(matrix, "size", 0) == 0:
                continue
            if matrix.shape[1] != query.shape[0]:
                continue
            norms = np.linalg.norm(matrix, axis=1)
            norms[norms == 0] = 1.0
            scores = (matrix @ query) / norms
            for position, score in enumerate(scores):
                metadata = bucket["metadatas"][position] or {}
                if max_classification_level is not None:
                    level = int(metadata.get("classification_level", 1))
                    if level > int(max_classification_level):
                        continue
                if wanted_ids and str(metadata.get("doc_id")) not in wanted_ids:
                    continue
                hits.append(_as_hit(float(score), bucket["texts"][position], metadata))
        hits.sort(key=lambda hit: hit["score"], reverse=True)
        return hits[:k]

    def delete_document(self, document_id: str) -> int:
        removed = 0
        for domain in DOMAINS:
            bucket = self._bucket(domain)
            keep = [index for index, metadata in enumerate(bucket["metadatas"])
                    if str((metadata or {}).get("doc_id")) != str(document_id)]
            if len(keep) == len(bucket["metadatas"]):
                continue
            removed += len(bucket["metadatas"]) - len(keep)
            bucket["ids"] = [bucket["ids"][index] for index in keep]
            bucket["texts"] = [bucket["texts"][index] for index in keep]
            bucket["metadatas"] = [bucket["metadatas"][index] for index in keep]
            if bucket["vectors"] is not None and getattr(bucket["vectors"], "size", 0):
                bucket["vectors"] = bucket["vectors"][keep]
            self._flush(domain)
        return removed

    def chunks_for_document(self, document_id: str) -> list[dict[str, Any]]:
        chunks: list[dict[str, Any]] = []
        for domain in DOMAINS:
            bucket = self._bucket(domain)
            for position, metadata in enumerate(bucket["metadatas"]):
                metadata = metadata or {}
                if str(metadata.get("doc_id")) != str(document_id):
                    continue
                chunks.append({
                    "chunk_id": int(metadata.get("chunk_id", 0)),
                    "text": bucket["texts"][position],
                    "domain": metadata.get("domain"),
                    "classification_level": metadata.get("classification_level"),
                    "origin": metadata.get("origin"),
                })
        chunks.sort(key=lambda chunk: chunk["chunk_id"])
        return chunks

    def count(self) -> int:
        return sum(len(self._bucket(domain)["metadatas"]) for domain in DOMAINS)

    def stats(self) -> dict[str, Any]:
        by_domain = {domain: len(self._bucket(domain)["metadatas"]) for domain in DOMAINS}
        return {"backend": self.name, "location": str(self.path),
                "chunks": sum(by_domain.values()), "by_domain": by_domain}


# ---------------------------------------------------------------------------
# Selection
# ---------------------------------------------------------------------------
_INDEX: BaseIndex | None = None


def _qdrant_importable() -> bool:
    try:
        import qdrant_client  # noqa: F401,PLC0415
    except Exception:  # noqa: BLE001
        return False
    return True


def get_index(backend: str | None = None) -> BaseIndex:
    """The process-wide index (cached; ``reset_index()`` in tests)."""
    global _INDEX
    if _INDEX is not None:
        return _INDEX
    choice = (backend or os.getenv("VECTOR_BACKEND") or "auto").strip().lower()
    if choice in ("qdrant", "auto") and _qdrant_importable():
        try:
            _INDEX = QdrantIndex(path=os.getenv("AGENTICA_QDRANT_PATH", DEFAULT_QDRANT_PATH))
            return _INDEX
        except Exception:  # noqa: BLE001 - a broken Qdrant must not break uploads
            if choice == "qdrant":
                raise
    _INDEX = LocalIndex(path=os.getenv("AGENTICA_INDEX_PATH", DEFAULT_LOCAL_PATH))
    return _INDEX


def reset_index() -> None:
    global _INDEX
    _INDEX = None


def close_index() -> None:
    """Release the backend (an embedded Qdrant store locks its folder)."""
    global _INDEX
    if _INDEX is None:
        return
    client = getattr(_INDEX, "client", None)
    if client is not None and hasattr(client, "close"):
        try:
            client.close()
        except Exception:  # noqa: BLE001 - closing is best effort
            pass
    _INDEX = None
