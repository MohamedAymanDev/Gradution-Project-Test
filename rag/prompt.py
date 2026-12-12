from typing import Any

SYSTEM_PROMPT = """You are a strict, accurate document assistant.
Follow these rules strictly:
1. Answer ONLY using the provided context.
2. Do NOT use external knowledge, prior knowledge, or make up any information.
3. Cite the exact source name in brackets (e.g., [source_name]) after each relevant fact.
4. If the context does not contain enough information to answer the question, reply with:
   - "Not found in the documents." (if the question is in English)
   - "المعلومة غير موجودة في المستندات." (if the question is in Arabic)
5. Always reply in the same language as the user's question (Arabic or English)."""


def build_prompt (builded_context : dict[str, Any] , query : str) :
    # FIXED (Instinct, Dec 10): four locals were assigned and never used, which
    # made `ruff check .` fail (F841) in the CI job. Only `context` is needed.
    context = builded_context.get("context")
    context = context.strip() if context else "No context provided."

    user_prompt = (f"Question:\n"
                   f"{query}\n\n"
                   f"context :\n"
                   f"{context}\n"
                   )
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": user_prompt}
    ] 