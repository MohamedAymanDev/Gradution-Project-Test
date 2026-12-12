"""P2 - RAG pipeline (chunking, embeddings, Qdrant store, retrieval, answers).

Importing this package stays cheap: the heavy LangChain stack is only touched when
``run_rag_pipeline`` is actually called, so provider config can be read without it.
"""

__all__ = ["run_rag_pipeline"]


def run_rag_pipeline(*args, **kwargs):
    """Call the real pipeline; imports the model stack on first use."""
    from rag.pipeline import run_rag_pipeline as _run
    return _run(*args, **kwargs)
