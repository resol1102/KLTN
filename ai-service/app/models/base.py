from typing import Protocol, Sequence

import numpy as np
from PIL import Image


class EmbeddingModel(Protocol):
    """Contract every embedding backend must satisfy.

    Both methods MUST return float32 arrays of shape (n, dim), L2-normalised, and text and
    image vectors MUST live in the same latent space (CLIP-style), because a text query is
    compared against image (keyframe) vectors.
    """

    name: str  # unique id, used as the index directory name (include config/version)
    dim: int

    def embed_text(self, texts: Sequence[str]) -> np.ndarray: ...

    def embed_images(self, images: Sequence[Image.Image]) -> np.ndarray: ...


class VideoSegmentModel(Protocol):
    """Contract for video-text retrieval models scoring multi-frame temporal segments (e.g. SPWA)."""

    name: str
    dim: int
    max_frames: int

    def encode_video_segments(self, segments: Sequence[Sequence[Image.Image]]) -> dict[str, np.ndarray]: ...

    def encode_query(self, text: str) -> dict[str, np.ndarray]: ...

    def score_segments(
        self,
        query_features: dict[str, np.ndarray],
        frame_features: np.ndarray,
        patch_features: np.ndarray,
        video_masks: np.ndarray,
        batch_size: int = 64,
    ) -> np.ndarray: ...


def l2_normalize(array: np.ndarray) -> np.ndarray:
    array = np.asarray(array, dtype=np.float32)
    norms = np.linalg.norm(array, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return array / norms
