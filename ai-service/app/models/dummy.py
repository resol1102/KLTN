import hashlib
from typing import Sequence

import numpy as np
from PIL import Image

from .base import l2_normalize


class DummyModel:
    """Deterministic fake model for plumbing tests (NOT semantic).

    Text = bag of hashed words, so queries sharing words with a chunk score high.
    Images = hashed colour histogram of their pixels.
    """

    dim = 64
    name = "dummy-v1"

    def _word_vec(self, word: str) -> np.ndarray:
        seed = int.from_bytes(hashlib.sha256(word.encode("utf-8")).digest()[:8], "little")
        return np.random.default_rng(seed).standard_normal(self.dim).astype(np.float32)

    def embed_text(self, texts: Sequence[str]) -> np.ndarray:
        vectors = []
        for text in texts:
            words = [w for w in text.lower().split() if w] or ["<empty>"]
            vectors.append(sum(self._word_vec(w) for w in words))
        return l2_normalize(np.stack(vectors))

    def embed_images(self, images: Sequence[Image.Image]) -> np.ndarray:
        vectors = []
        for image in images:
            small = np.asarray(image.convert("RGB").resize((8, 8)), dtype=np.float32).reshape(-1, 3)
            mean = small.mean(axis=0)
            key = f"img:{int(mean[0] // 32)}:{int(mean[1] // 32)}:{int(mean[2] // 32)}"
            vectors.append(self._word_vec(key))
        return l2_normalize(np.stack(vectors))
