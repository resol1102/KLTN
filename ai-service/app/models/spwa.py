import hashlib
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import Sequence

import numpy as np
from PIL import Image

from .base import l2_normalize

_SPECIAL_TOKENS = {
    "CLS_TOKEN": "<|startoftext|>",
    "SEP_TOKEN": "<|endoftext|>",
}


def _strip_module_prefix(state_dict: dict) -> dict:
    cleaned = {}
    for key, value in state_dict.items():
        if key.startswith("module."):
            cleaned[key[7:]] = value
        else:
            cleaned[key] = value
    return cleaned


class SPWAModel:
    """Wrapper around SPWA (UCoFiA + Sparse Patch-Word Alignment) in SPWA/eval_t2v."""

    def __init__(
        self,
        model_path: str = "",
        clip_name: str = "ViT-B/32",
        max_frames: int = 12,
        max_words: int = 32,
        device: str | None = None,
    ):
        import torch
        from torchvision.transforms import CenterCrop, Compose, InterpolationMode, Normalize, Resize, ToTensor

        spwa_eval_dir = Path(__file__).resolve().parents[2] / "SPWA" / "eval_t2v"
        if str(spwa_eval_dir) not in sys.path:
            sys.path.insert(0, str(spwa_eval_dir))

        from modules.modeling_ucofia import UCoFiA
        from modules.tokenization_clip import SimpleTokenizer as ClipTokenizer

        self._torch = torch
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.max_frames = max_frames
        self.max_words = max_words

        task_config = SimpleNamespace(
            local_rank=0,
            rank=0,
            world_size=1,
            max_words=max_words,
            max_frames=max_frames,
            loose_type=True,
            linear_patch="2d",
            sim_header="seqTransf",
            pretrained_clip_name=clip_name,
            cross_model="cross-base",
            cross_num_hidden_layers=4,
            pixel_sparse_ratio=0.5,
            pixel_aggr_ratio=0.4,
        )

        state_dict = None
        checkpoint_stem = None
        if model_path:
            ckpt_path = Path(model_path)
            if not ckpt_path.is_file():
                raise FileNotFoundError(f"SPWA checkpoint not found: {ckpt_path}")
            loaded = torch.load(str(ckpt_path), map_location="cpu")
            if isinstance(loaded, dict) and "state_dict" in loaded:
                loaded = loaded["state_dict"]
            state_dict = _strip_module_prefix(loaded)
            checkpoint_stem = ckpt_path.stem

        cache_dir = str(spwa_eval_dir / "modules" / "cache")
        model = UCoFiA.from_pretrained(
            "cross-base",
            cache_dir=cache_dir,
            state_dict=state_dict,
            task_config=task_config,
        )
        # UCoFiA converts CLIP weights to fp16; CPU Conv2d requires fp32.
        if not self.device.startswith("cuda"):
            model = model.float()
        self.model = model.to(self.device).eval()

        self.name = (
            f"spwa-{clip_name}-{checkpoint_stem}" if checkpoint_stem else f"spwa-{clip_name}-pretrained"
        )
        self.dim = int(self.model.clip.text_projection.shape[1])
        self._tokenizer = ClipTokenizer()

        image_resolution = int(getattr(self.model.clip.visual, "input_resolution", 224))
        self._preprocess = Compose(
            [
                Resize(image_resolution, interpolation=InterpolationMode.BICUBIC),
                CenterCrop(image_resolution),
                lambda image: image.convert("RGB"),
                ToTensor(),
                Normalize(
                    (0.48145466, 0.4578275, 0.40821073),
                    (0.26862954, 0.26130258, 0.27577711),
                ),
            ]
        )
        self._image_resolution = image_resolution

    def _prepare_segment(self, frames: Sequence[Image.Image]):
        torch = self._torch
        if not frames:
            raise ValueError("Cannot encode an empty video segment")
        if len(frames) > self.max_frames:
            indices = np.linspace(0, len(frames) - 1, self.max_frames, dtype=int)
            selected = [frames[int(i)] for i in indices]
        else:
            selected = list(frames)

        video_tensor = torch.zeros((self.max_frames, 3, self._image_resolution, self._image_resolution), dtype=torch.float32)
        video_mask = torch.zeros((self.max_frames,), dtype=torch.long)
        for idx, frame in enumerate(selected):
            video_tensor[idx] = self._preprocess(frame.convert("RGB"))
            video_mask[idx] = 1
        return video_tensor, video_mask

    def encode_video_segments(self, segments: Sequence[Sequence[Image.Image]]) -> dict[str, np.ndarray]:
        torch = self._torch
        if not segments:
            return {
                "frame_features": np.zeros((0, self.max_frames, self.dim), dtype=np.float32),
                "patch_features": np.zeros((0, 0, self.dim), dtype=np.float32),
                "video_masks": np.zeros((0, self.max_frames), dtype=np.uint8),
            }

        frame_list: list[np.ndarray] = []
        patch_list: list[np.ndarray] = []
        mask_list: list[np.ndarray] = []
        batch_size = 8

        for start in range(0, len(segments), batch_size):
            batch_segments = segments[start : start + batch_size]
            prepared = [self._prepare_segment(seg) for seg in batch_segments]
            video = torch.stack([p[0] for p in prepared], dim=0).to(self.device)  # (B, T, 3, H, W)
            video = video.unsqueeze(1).unsqueeze(1)  # (B, 1, 1, T, 3, H, W)
            mask = torch.stack([p[1] for p in prepared], dim=0).to(self.device)  # (B, T)

            with torch.no_grad():
                visual_output, visual_pixel_output = self.model.get_visual_output(video, mask)

            frame_list.append(visual_output.float().cpu().numpy())
            patch_list.append(visual_pixel_output.float().cpu().numpy())
            mask_list.append(mask.cpu().numpy().astype(np.uint8))

        return {
            "frame_features": np.concatenate(frame_list, axis=0).astype(np.float32),
            "patch_features": np.concatenate(patch_list, axis=0).astype(np.float32),
            "video_masks": np.concatenate(mask_list, axis=0).astype(np.uint8),
        }

    def encode_query(self, text: str) -> dict[str, np.ndarray]:
        torch = self._torch
        words = self._tokenizer.tokenize(text or "")
        words = [_SPECIAL_TOKENS["CLS_TOKEN"]] + words
        max_len_with_cls = self.max_words - 1
        if len(words) > max_len_with_cls:
            words = words[:max_len_with_cls]
        words = words + [_SPECIAL_TOKENS["SEP_TOKEN"]]

        input_ids = self._tokenizer.convert_tokens_to_ids(words)
        attention_mask = [1] * len(input_ids)
        segment_ids = [0] * len(input_ids)
        while len(input_ids) < self.max_words:
            input_ids.append(0)
            attention_mask.append(0)
            segment_ids.append(0)

        ids_t = torch.tensor([input_ids], dtype=torch.long, device=self.device)
        mask_t = torch.tensor([attention_mask], dtype=torch.long, device=self.device)
        seg_t = torch.tensor([segment_ids], dtype=torch.long, device=self.device)

        with torch.no_grad():
            sequence_output, seq_features = self.model.get_sequence_output(ids_t, seg_t, mask_t)

        return {
            "sequence_output": sequence_output.float().cpu().numpy().astype(np.float32),
            "seq_features": seq_features.float().cpu().numpy().astype(np.float32),
            "attention_mask": np.asarray([attention_mask], dtype=np.int64),
        }

    def score_segments(
        self,
        query_features: dict[str, np.ndarray],
        frame_features: np.ndarray,
        patch_features: np.ndarray,
        video_masks: np.ndarray,
        batch_size: int = 64,
    ) -> np.ndarray:
        torch = self._torch
        total = len(frame_features)
        if total == 0:
            return np.zeros((0,), dtype=np.float32)

        seq_out = torch.from_numpy(query_features["sequence_output"]).float().to(self.device)
        seq_feat = torch.from_numpy(query_features["seq_features"]).float().to(self.device)
        attn_mask = torch.from_numpy(query_features["attention_mask"]).long().to(self.device)

        scores: list[np.ndarray] = []
        with torch.no_grad():
            for start in range(0, total, batch_size):
                end = min(start + batch_size, total)
                vis_b = torch.from_numpy(frame_features[start:end]).float().to(self.device)
                pix_b = torch.from_numpy(patch_features[start:end]).float().to(self.device)
                mask_b = torch.from_numpy(video_masks[start:end]).long().to(self.device)
                sim_1, sim_2, sim_3, _ = self.model.get_similarity_logits(
                    seq_out,
                    seq_feat,
                    vis_b,
                    pix_b,
                    attn_mask,
                    mask_b,
                    shaped=True,
                    loose_type=True,
                )
                sim = ((sim_1 + sim_2 + sim_3) / 3.0).reshape(-1)
                scores.append(sim.float().cpu().numpy())

        return np.concatenate(scores, axis=0).astype(np.float32)


class DummySPWAModel:
    """Deterministic pure-numpy mock implementing VideoSegmentModel for tests without PyTorch/GPU."""

    name = "dummy-spwa-v1"
    dim = 64
    tokens_per_frame = 4

    def __init__(self, max_frames: int = 12, max_words: int = 32):
        self.max_frames = max_frames
        self.max_words = max_words

    def _hash_vec(self, key: str) -> np.ndarray:
        seed = int.from_bytes(hashlib.sha256(key.encode("utf-8")).digest()[:8], "little")
        return np.random.default_rng(seed).standard_normal(self.dim).astype(np.float32)

    def _frame_vec(self, image: Image.Image) -> np.ndarray:
        small = np.asarray(image.convert("RGB").resize((8, 8)), dtype=np.float32).reshape(-1, 3)
        mean = small.mean(axis=0)
        key = f"img:{int(mean[0] // 32)}:{int(mean[1] // 32)}:{int(mean[2] // 32)}"
        return self._hash_vec(key)

    def encode_video_segments(self, segments: Sequence[Sequence[Image.Image]]) -> dict[str, np.ndarray]:
        n_pix = self.max_frames * self.tokens_per_frame
        if not segments:
            return {
                "frame_features": np.zeros((0, self.max_frames, self.dim), dtype=np.float32),
                "patch_features": np.zeros((0, n_pix, self.dim), dtype=np.float32),
                "video_masks": np.zeros((0, self.max_frames), dtype=np.uint8),
            }

        frames_out = np.zeros((len(segments), self.max_frames, self.dim), dtype=np.float32)
        patches_out = np.zeros((len(segments), n_pix, self.dim), dtype=np.float32)
        masks_out = np.zeros((len(segments), self.max_frames), dtype=np.uint8)

        for s_idx, seg in enumerate(segments):
            if not seg:
                continue
            if len(seg) > self.max_frames:
                indices = np.linspace(0, len(seg) - 1, self.max_frames, dtype=int)
                selected = [seg[int(i)] for i in indices]
            else:
                selected = list(seg)
            for f_idx, img in enumerate(selected):
                vec = self._frame_vec(img)
                vec = l2_normalize(vec.reshape(1, -1))[0]
                frames_out[s_idx, f_idx] = vec
                masks_out[s_idx, f_idx] = 1
                start = f_idx * self.tokens_per_frame
                patches_out[s_idx, start : start + self.tokens_per_frame] = vec

        return {
            "frame_features": frames_out,
            "patch_features": patches_out,
            "video_masks": masks_out,
        }

    def encode_query(self, text: str) -> dict[str, np.ndarray]:
        words = [w for w in (text or "").lower().split() if w][: self.max_words] or ["<empty>"]
        seq_features = np.zeros((1, self.max_words, self.dim), dtype=np.float32)
        attention_mask = np.zeros((1, self.max_words), dtype=np.int64)
        word_vecs = []
        for idx, word in enumerate(words):
            vec = l2_normalize(self._hash_vec(word).reshape(1, -1))[0]
            seq_features[0, idx] = vec
            attention_mask[0, idx] = 1
            word_vecs.append(vec)
        sentence = l2_normalize(np.sum(word_vecs, axis=0, keepdims=True)).reshape(1, 1, self.dim)
        return {
            "sequence_output": sentence.astype(np.float32),
            "seq_features": seq_features,
            "attention_mask": attention_mask,
        }

    def score_segments(
        self,
        query_features: dict[str, np.ndarray],
        frame_features: np.ndarray,
        patch_features: np.ndarray,
        video_masks: np.ndarray,
        batch_size: int = 64,
    ) -> np.ndarray:
        total = len(frame_features)
        if total == 0:
            return np.zeros((0,), dtype=np.float32)

        sentence = query_features["sequence_output"].reshape(-1)
        words = query_features["seq_features"][0]
        attn_mask = query_features["attention_mask"][0].astype(bool)
        valid_words = words[attn_mask]
        if len(valid_words) == 0:
            valid_words = sentence.reshape(1, -1)

        out = np.zeros((total,), dtype=np.float32)
        for i in range(total):
            mask = video_masks[i].astype(bool)
            valid_frames = frame_features[i][mask] if np.any(mask) else frame_features[i][:1]

            # Branch 1: video-sentence global similarity
            video_global = valid_frames.mean(axis=0, keepdims=True)
            video_global = l2_normalize(video_global)[0]
            s1 = float(sentence @ video_global)

            # Branch 2: sentence-frame max similarity
            frame_sims = valid_frames @ sentence
            s2 = float(np.max(frame_sims))

            # Branch 3: patch-word alignment similarity
            patches = patch_features[i]
            if patches.shape[0] > 0:
                pw_sim = valid_words @ patches.T  # (L_w, N_pix)
                s3 = float(0.5 * (pw_sim.max(axis=1).mean() + pw_sim.max(axis=0).mean()))
            else:
                s3 = 0.0

            out[i] = (s1 + s2 + s3) / 3.0

        return out
