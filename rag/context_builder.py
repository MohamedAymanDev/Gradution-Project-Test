# Dedupe ---> شبهه بالظبط او شبه بنسبه معينه  90% 
# max tokens ----> 3000
import re
from typing import Any, Dict, List

# =========================
# 1. Tokenizer
# =========================

try:
    import tiktoken
    _ENCODING = tiktoken.get_encoding("cl100k_base")

except ImportError:
    _ENCODING = None


# =========================
# 2. Count Tokens
# =========================

def count_tokens(text: str) -> int:

    if not text:
        return 0

    if _ENCODING is not None:
        return len(_ENCODING.encode(text))

    # Fallback: approximately 4 characters per token
    return max(1, len(text) // 4)


# =========================
# 3. Normalize Text
# =========================

def _normalize_text(text: str) -> str:

    text = text.strip().lower()

    text = re.sub(r"\s+", " ", text)

    return text


# =========================
# 4. Jaccard Similarity
# =========================

def _jaccard_similarity(text_a: str, text_b: str) -> float:

    words_a = set(_normalize_text(text_a).split())
    words_b = set(_normalize_text(text_b).split())

    if not words_a or not words_b:
        return 0.0

    intersection = words_a & words_b
    union = words_a | words_b

    similarity = len(intersection) / len(union)

    return similarity


# =========================
# 5. Deduplicate Chunks
# =========================

def deduplicate_chunks(
    sorted_chunks: List[Dict[str, Any]],
    similarity_threshold: float
) -> List[Dict[str, Any]]:

    unique_chunks = []

    seen_ids = set()
    seen_texts = set()

    for chunk in sorted_chunks:

        text = chunk.get("text", "")                ####

        if not text.strip():                        ####
            continue                                ####

        # 1. Check duplicate Source and Chunk ID
        source = chunk.get("source")
        chunk_id = chunk.get("chunk_id")

        if source is not None and chunk_id is not None:

            key = (source, chunk_id)

            if key in seen_ids:
                continue

            seen_ids.add(key)

        # 2. Check exact text duplication
        norm_text = _normalize_text(text)

        if norm_text in seen_texts:
            continue

        # 3. Check high text similarity
        is_near_duplicate = any(
            _jaccard_similarity(norm_text, existing_text)
            >= similarity_threshold

            for existing_text in seen_texts
        )

        if is_near_duplicate:
            continue

        seen_texts.add(norm_text)

        unique_chunks.append(chunk)

    return unique_chunks


# =========================
# 6. Format Chunk
# =========================

def format_chunk(
    chunk: Dict[str, Any],
    index: int
) -> str:

    meta_parts = [
        f"Source: {chunk.get('source') or 'Unknown'}"
    ]

    if chunk.get("domain"):                                ####
        meta_parts.append(f"Domain: {chunk['domain']}")

    if chunk.get("document_type"):
        meta_parts.append(f"Type: {chunk['document_type']}")

    if chunk.get("effective_date"):
        meta_parts.append(
            f"Effective Date: {chunk['effective_date']}"
        )

    if chunk.get("score") is not None:
        meta_parts.append(
            f"Score: {chunk['score']:.3f}"
        )

    header = f"[{index}] " + " | ".join(meta_parts)

    formatted_text = f"{header}\n{chunk['text'].strip()}"

    return formatted_text        # text + domain + source + document_type + date


# =========================
# 7. Build Context
# =========================

def build_context(
    retrieved_chunks: List[Dict[str, Any]],
    max_tokens: int = 3000,
    similarity_threshold: float = 0.90
) -> Dict[str, Any]:

    if not retrieved_chunks:                  ####

        return {
            "context": "",
            "used_chunks": [],
            "sources": [],
            "total_tokens": 0
        }

    # 1. Ranking: Sort by score (highest first)

    sorted_chunks = sorted(
        retrieved_chunks,
        key=lambda x: x.get("score", 0.0),
        reverse=True
    )

    # 2. Deduplication

    unique_chunks = deduplicate_chunks(
        sorted_chunks,
        similarity_threshold=similarity_threshold
    )

    # 3. Token Budget

    separator = "\n\n---\n\n"

    sep_tokens = count_tokens(separator)

    chosen_chunks = []
    formatted_blocks = []

    current_tokens = 0

    for chunk in unique_chunks:

        formatted = format_chunk(
            chunk,
            index=len(chosen_chunks) + 1
        )

        block_tokens = count_tokens(formatted)

        added_tokens = block_tokens

        if formatted_blocks:
            added_tokens += sep_tokens

        # Check token budget

        if current_tokens + added_tokens > max_tokens:
            continue

        chosen_chunks.append(chunk)

        formatted_blocks.append(formatted)

        current_tokens += added_tokens


    # 4. Collect Sources

    sources = []
    #seen_sources = set()

    for chunk in chosen_chunks:

        #source = chunk.get("source")

        #if source and source not in seen_sources:

            #seen_sources.add(source)

            sources.append({
                "doc_id": chunk.get("doc_id"),
                "origin": chunk.get("origin"),
                "source": chunk.get("source"),
                "domain": chunk.get("domain"),
                "document_type": chunk.get("document_type"),
                "chunk_id" : chunk.get("chunk_id"),
                "effective_date": chunk.get("effective_date"),
                "score" : chunk.get("score"),
                "classification_level" : chunk.get("classification_level")
            })

    # 5. Build Final Context

    context = separator.join(formatted_blocks)

    return {
        "context": context,              #str
        "used_chunks": chosen_chunks,    #list[dict]
        "sources": sources,              #list[dict]
        "total_tokens": current_tokens   #int
    }