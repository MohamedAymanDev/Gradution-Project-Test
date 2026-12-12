import os
from pathlib import Path

from .context_builder import build_context
from .embeddings import create_embedding_model
from .ingest import DEFAULT_QDRANT_PATH, ingest_documents
from .llm import invoke_with_fallback
from .prompt import build_prompt
from .retriever import retrieve_chunks, retrieve_from_index
from .vector_store import load_vectorstores

VALID_DOMAINS = ["hr", "finance", "company"]
# Below this similarity the pipeline answers "not found" instead of letting the
# model improvise. Read from the environment because the score scale belongs to
# the embedder: BGE-M3 cosine scores sit higher than the local hashing fallback.
SCORE_THRESHOLD = float(os.getenv("RAG_SCORE_THRESHOLD", "0.3"))
MODEL_NAME = "BAAI/bge-m3"

# هيتخزن هنا مرة واحدة بس طول ما السيرفر شغال
_VECTOR_STORES = None


def _answer_text(answer) -> str:
    """Plain text from a chat response, whatever shape the provider returns."""
    content = getattr(answer, "content", answer)
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict) and block.get("type") == "text":
                parts.append(str(block.get("text", "")))
        return "".join(parts)
    return str(content)


def get_vector_stores():
    global _VECTOR_STORES
    if _VECTOR_STORES is None:
        if not Path(DEFAULT_QDRANT_PATH).exists():
            _VECTOR_STORES = ingest_documents()
        else:
            embedding = create_embedding_model(model_name=MODEL_NAME)
            _VECTOR_STORES = load_vectorstores(
                embedding=embedding,
                qdrant_path=DEFAULT_QDRANT_PATH,
                domains=VALID_DOMAINS
            )
    return _VECTOR_STORES


def run_rag_pipeline(query: str,
                    domain: str | None = None,
                    max_classification_level: int = 1):
    # 1. Normalize & Validate domain
    if domain is not None:
        domain = domain.strip().lower()
        if domain not in VALID_DOMAINS:
            return {
                "answer": "The requested domain is not supported.",
                "sources": [],
                "domain": domain,
                "confidence": 0.0,
                "status": "unsupported_domain"
            }

    # 2. Retrieve from the shared index first: it holds the knowledge base *and*
    #    every document uploaded through the API (rag/index.py, fed by
    #    backend/app/services/ingestion.py).
    retrieved_chunks = retrieve_from_index(
        query=query,
        domain=domain,
        max_classification_level=max_classification_level,
        k=10,
    )

    # 3. Nothing indexed yet (first run on a fresh machine): build the week-1
    #    collections from data/knowledge_bases and search those instead.
    if not retrieved_chunks:
        vector_stores = get_vector_stores()
        retrieved_chunks = retrieve_chunks(
            query=query,
            domain=domain,
            vectorstores=vector_stores,
            max_classification_level=max_classification_level,
            k=10
        )

    

    # 3. Check empty results
    if not retrieved_chunks:
        return {
            "answer": "Not found in the documents.",
            "sources": [],
            "domain": domain,
            "confidence": 0.0,
            "status": "no_relevant_chunks (no retrieved_chunks)"
        }

    # 4. Check relevance score
    highest_score = max(
        chunk.get("score", 0.0)
        for chunk in retrieved_chunks
    )

    if highest_score < SCORE_THRESHOLD:
        return {
            "answer": "Not found in the documents.",
            "sources": [],
            "domain": domain,
            "confidence": 0.0,
            "status": "no_relevant_chunks (not relevant)"
        }

    # 5. Build context
    builded_context = build_context(retrieved_chunks=retrieved_chunks,
                                    max_tokens= 3000,             # already default
                                    similarity_threshold= 0.90    # already default
                                     )

    if not builded_context["context"]:
        return {
            "answer": "Not found in the documents.",
            "sources": [],
            "domain": domain,
            "confidence": 0.0,
            "status": "no_relevant_chunks (no builded_context)"
        }

    # 6. Build prompt
    prompt = build_prompt(
        builded_context=builded_context,
        query=query
    )

    # 7. Ask the chain in LLM_PROVIDERS; the first provider that answers wins
    llm_answer = invoke_with_fallback(prompt)

    return {
        "answer": _answer_text(llm_answer.answer),

        "domain": domain,
        "confidence": highest_score,
        "status": "success",
        "sources": builded_context["sources"],
        "llm_provider": llm_answer.provider,
        "llm_model": llm_answer.model,
        "llm_failures": list(llm_answer.failures),
    }

   