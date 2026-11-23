import re


def clean_text(text: str) -> str:
    text = re.sub(r"https?://\S+", " ", text or "")
    return re.sub(r"\s+", " ", text).strip()


def chunk_words(text: str, max_words: int = 22, overlap: int = 6) -> list[str]:
    """Split into short overlapping chunks. PE-Core's text tower reads only 32 tokens, so chunks
    must stay short (~22 words) or the tail would be silently truncated."""
    words = clean_text(text).split()
    if not words:
        return []
    if len(words) <= max_words:
        return [" ".join(words)]
    step = max(1, max_words - overlap)
    chunks = []
    for start in range(0, len(words), step):
        chunks.append(" ".join(words[start : start + max_words]))
        if start + max_words >= len(words):
            break
    return chunks
