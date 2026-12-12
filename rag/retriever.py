from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:  # pragma: no cover - typing only, keeps the module importable
    from langchain_qdrant import QdrantVectorStore


def retrieve_from_index(
    query: str,
    domain: str | None = None,
    max_classification_level: int | None = None,
    k: int = 10,
    doc_ids: list[str] | None = None,
) -> list[dict[str, Any]]:
    """Search the shared index (knowledge base + uploads) in ``rag/index.py``.

    Returns the same hit shape the Qdrant path below returns, so the rest of the
    pipeline does not care which backend answered.
    """
    from rag.embeddings import get_embedder  # noqa: PLC0415
    from rag.index import get_index  # noqa: PLC0415

    if isinstance(domain, str):
        domain = domain.strip().lower()
    vector = get_embedder().embed_query(query)
    return get_index().search(
        vector=vector,
        k=k,
        domain=domain,
        max_classification_level=max_classification_level,
        doc_ids=doc_ids,
    )


def retrieve_chunks(
            query:str, 
            vectorstores: "dict[str, QdrantVectorStore]",
            domain: str | None = None,
            max_classification_level: int | None = None,
            k=10
            ) -> list[dict[str, Any]] :

    # Normalize domain (لو مبعوت كنص)
    if isinstance(domain, str):
        domain = domain.strip().lower()


    # 1. Select collections (Fallback to all if domain is not found)
    if domain in vectorstores:
        selected_vectorstores = {
            domain: vectorstores[domain]
        }
    else:
        selected_vectorstores = vectorstores
  
    from qdrant_client.models import FieldCondition, Filter, Range  # noqa: PLC0415

    # classification_level filter 
    # بناء فلتر الصلاحيات لو مبعوت
    qdrant_filter = None
    if max_classification_level is not None:
        qdrant_filter = Filter(
            must=[
                FieldCondition(
                    key="metadata.classification_level",
                    range=Range(lte=max_classification_level)  # lte = أقل من أو يساوي
                )
            ]
        )


    # 2. Retrieve from selected collections
    retrieved_chunks = []

    for domain_name, vs in selected_vectorstores.items():

        results = vs.similarity_search_with_score(
            query=query,
            k=k,
            filter=qdrant_filter
        )

        # 3. Prepare results
        for doc, score in results:

            retrieved_chunks.append({
                "score": float(score),
                "text": doc.page_content,
                "domain": doc.metadata.get("domain", domain_name),
                "source": doc.metadata.get("source"),
                "chunk_id": doc.metadata.get("chunk_id"),
                "classification_level": doc.metadata.get("classification_level"),
                "document_type": doc.metadata.get("document_type"),
                "effective_date": doc.metadata.get("effective_date")
            })

    # 4. Sort results by similarity score
    retrieved_chunks.sort(
        key=lambda x: x["score"],
        reverse=True
    )

    # 5. Return top-k results globally
    return retrieved_chunks[:k]