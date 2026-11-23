from typing import Sequence

import numpy as np
from PIL import Image

from .base import l2_normalize


class PECoreModel:
    """Meta Perception Encoder (PE-Core) CLIP-style model: shared image/video + text space.

    Requires the `perception_models` package (see README). Note the text tower only reads
    32 tokens (B/L) or 72 tokens (G), so callers must feed short chunks.
    """

    def __init__(self, config: str = "PE-Core-B16-224", device: str | None = None):
        import torch
        import core.vision_encoder.pe as pe
        import core.vision_encoder.transforms as transforms

        self._torch = torch
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.name = f"pe_core-{config}"
        self.model = pe.CLIP.from_config(config, pretrained=True).to(self.device).eval()
        self._preprocess = transforms.get_image_transform(self.model.image_size)
        self._tokenizer = transforms.get_text_tokenizer(self.model.context_length)
        self.dim = int(self.embed_text(["probe"]).shape[1])

    def _autocast(self):
        torch = self._torch
        if self.device.startswith("cuda"):
            return torch.autocast("cuda")
        return torch.autocast("cpu", enabled=False)

    def embed_text(self, texts: Sequence[str]) -> np.ndarray:
        torch = self._torch
        out = []
        for start in range(0, len(texts), 64):
            batch = list(texts[start : start + 64])
            tokens = self._tokenizer(batch).to(self.device)
            with torch.no_grad(), self._autocast():
                if hasattr(self.model, "encode_text"):
                    features = self.model.encode_text(tokens, normalize=True)
                else:  # fall back to the forward() API shown in the model card
                    _, features, _ = self.model(None, tokens)
            out.append(features.float().cpu().numpy())
        return l2_normalize(np.concatenate(out, axis=0))

    def embed_images(self, images: Sequence[Image.Image]) -> np.ndarray:
        torch = self._torch
        out = []
        for start in range(0, len(images), 16):
            batch = [self._preprocess(image.convert("RGB")) for image in images[start : start + 16]]
            tensor = torch.stack(batch).to(self.device)
            with torch.no_grad(), self._autocast():
                if hasattr(self.model, "encode_image"):
                    features = self.model.encode_image(tensor, normalize=True)
                else:
                    features, _, _ = self.model(tensor, None)
            out.append(features.float().cpu().numpy())
        return l2_normalize(np.concatenate(out, axis=0))
