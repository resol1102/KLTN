import os
import re
from dataclasses import dataclass, field


try:  # load ai-service/.env when present (python-dotenv ships with uvicorn[standard])
    from dotenv import load_dotenv

    load_dotenv()
except Exception:
    pass


def _get(name: str, default: str = "") -> str:
    raw = os.environ.get(name, default)
    # allow inline comments in .env style values: "value   # comment"
    return raw.split(" #")[0].strip()


@dataclass
class Settings:
    api_key: str = field(default_factory=lambda: _get("AI_SERVICE_API_KEY"))
    embed_model: str = field(default_factory=lambda: _get("AI_EMBED_MODEL", "pe_core"))
    pe_config: str = field(default_factory=lambda: _get("PE_CORE_CONFIG", "PE-Core-B16-224"))
    device: str = field(default_factory=lambda: _get("AI_DEVICE"))
    data_dir: str = field(default_factory=lambda: _get("AI_DATA_DIR", "./data"))
    translator: str = field(default_factory=lambda: _get("TRANSLATOR_PROVIDER", "deep_translator"))
    keyframe_every_sec: float = field(default_factory=lambda: float(_get("KEYFRAME_EVERY_SEC", "4")))
    max_keyframes: int = field(default_factory=lambda: int(_get("MAX_KEYFRAMES", "60")))
    keyframe_dedup_sim: float = field(default_factory=lambda: float(_get("KEYFRAME_DEDUP_SIM", "0.97")))
    max_transcript_chunks: int = field(default_factory=lambda: int(_get("MAX_TRANSCRIPT_CHUNKS", "40")))
    max_blog_images: int = field(default_factory=lambda: int(_get("MAX_BLOG_IMAGES", "4")))
    rrf_k: int = field(default_factory=lambda: int(_get("RRF_K", "60")))
    weight_visual: float = field(default_factory=lambda: float(_get("WEIGHT_VISUAL", "1.0")))
    weight_textual: float = field(default_factory=lambda: float(_get("WEIGHT_TEXTUAL", "1.0")))
    spwa_mode: str = field(default_factory=lambda: _get("SPWA_MODE", "auto"))
    spwa_model_path: str = field(default_factory=lambda: _get("SPWA_MODEL_PATH", ""))
    spwa_clip_name: str = field(default_factory=lambda: _get("SPWA_CLIP_NAME", "ViT-B/32"))
    spwa_max_frames: int = field(default_factory=lambda: int(_get("SPWA_MAX_FRAMES", "12")))
    spwa_max_words: int = field(default_factory=lambda: int(_get("SPWA_MAX_WORDS", "32")))
    spwa_segment_stride: int = field(default_factory=lambda: int(_get("SPWA_SEGMENT_STRIDE", "6")))
    spwa_max_segments: int = field(default_factory=lambda: int(_get("SPWA_MAX_SEGMENTS", "8")))
    spwa_batch_size: int = field(default_factory=lambda: int(_get("SPWA_BATCH_SIZE", "64")))
    weight_spwa: float = field(default_factory=lambda: float(_get("WEIGHT_SPWA", "1.0")))

    def model_slug(self, model_name: str) -> str:
        """Each embedding model gets its own index directory so switching models never mixes spaces."""
        return re.sub(r"[^A-Za-z0-9_.-]+", "_", model_name)
