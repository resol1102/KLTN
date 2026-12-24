import json
import threading
from dataclasses import dataclass
from pathlib import Path

import numpy as np

try:  # optional accelerator
    import faiss  # type: ignore
except Exception:  # pragma: no cover
    faiss = None

# kind -> channel. Image-text similarities and text-text similarities are not comparable, so
# each channel is ranked on its own and fused later (Reciprocal Rank Fusion).
VISUAL_KINDS = {"keyframe", "image"}
TEXTUAL_KINDS = {"transcript", "text", "description"}
CHANNEL_OF = {**{k: "visual" for k in VISUAL_KINDS}, **{k: "textual" for k in TEXTUAL_KINDS}}


@dataclass
class Hit:
    score: float
    entity_type: str
    entity_id: str
    kind: str
    ts: float | None
    snippet: str | None


class VectorStore:
    """Persistent multi-vector store: many vectors per entity (movie / blog).

    Two partitions (visual, textual). Search uses faiss IndexFlatIP when available, otherwise
    an exact numpy matmul. Both are exact; faiss is simply faster for large collections.
    """

    def __init__(self, directory: str, dim: int):
        self.dir = Path(directory)
        self.dim = dim
        self.lock = threading.RLock()
        self.vectors = {c: np.zeros((0, dim), dtype=np.float32) for c in ("visual", "textual")}
        self.meta: dict[str, list[dict]] = {"visual": [], "textual": []}
        self.entities: dict[str, dict] = {}  # "type:id" -> {"hash": str, "count": int}
        self._faiss: dict[str, object | None] = {"visual": None, "textual": None}
        self._load()

    # ---- persistence -------------------------------------------------------------------
    def _load(self) -> None:
        self.dir.mkdir(parents=True, exist_ok=True)
        for channel in self.vectors:
            vec_path, meta_path = self.dir / f"{channel}.npy", self.dir / f"{channel}.json"
            if vec_path.exists() and meta_path.exists():
                loaded = np.load(vec_path)
                if loaded.ndim == 2 and loaded.shape[1] == self.dim:
                    self.vectors[channel] = loaded.astype(np.float32)
                    self.meta[channel] = json.loads(meta_path.read_text(encoding="utf-8"))
        entities_path = self.dir / "entities.json"
        if entities_path.exists():
            self.entities = json.loads(entities_path.read_text(encoding="utf-8"))

    def save(self) -> None:
        with self.lock:
            for channel in self.vectors:
                np.save(self.dir / f"{channel}.npy", self.vectors[channel])
                (self.dir / f"{channel}.json").write_text(
                    json.dumps(self.meta[channel], ensure_ascii=False), encoding="utf-8"
                )
            (self.dir / "entities.json").write_text(json.dumps(self.entities), encoding="utf-8")

    # ---- mutation ----------------------------------------------------------------------
    @staticmethod
    def key(entity_type: str, entity_id: str) -> str:
        return f"{entity_type}:{entity_id}"

    def get_hash(self, entity_type: str, entity_id: str) -> str | None:
        entry = self.entities.get(self.key(entity_type, entity_id))
        return entry["hash"] if entry else None

    def replace_entity(self, entity_type: str, entity_id: str, content_hash: str, items: list[dict]) -> int:
        """items: [{"kind", "vector", "ts"?, "snippet"?}]. Replaces every vector of the entity."""
        with self.lock:
            self._delete_locked(entity_type, entity_id)
            by_channel: dict[str, list[dict]] = {"visual": [], "textual": []}
            for item in items:
                by_channel[CHANNEL_OF[item["kind"]]].append(item)
            for channel, group in by_channel.items():
                if not group:
                    continue
                matrix = np.stack([np.asarray(i["vector"], dtype=np.float32) for i in group])
                self.vectors[channel] = np.vstack([self.vectors[channel], matrix])
                self.meta[channel].extend(
                    {
                        "entity_type": entity_type,
                        "entity_id": entity_id,
                        "kind": i["kind"],
                        "ts": i.get("ts"),
                        "snippet": (i.get("snippet") or "")[:300] or None,
                    }
                    for i in group
                )
                self._faiss[channel] = None
            self.entities[self.key(entity_type, entity_id)] = {"hash": content_hash, "count": len(items)}
            self.save()
            return len(items)

    def delete_entity(self, entity_type: str, entity_id: str) -> bool:
        with self.lock:
            existed = self._delete_locked(entity_type, entity_id)
            if existed:
                self.save()
            return existed

    def _delete_locked(self, entity_type: str, entity_id: str) -> bool:
        existed = self.entities.pop(self.key(entity_type, entity_id), None) is not None
        for channel in self.vectors:
            keep = [
                i
                for i, m in enumerate(self.meta[channel])
                if not (m["entity_type"] == entity_type and m["entity_id"] == entity_id)
            ]
            if len(keep) != len(self.meta[channel]):
                self.vectors[channel] = self.vectors[channel][keep]
                self.meta[channel] = [self.meta[channel][i] for i in keep]
                self._faiss[channel] = None
        return existed

    # ---- search ------------------------------------------------------------------------
    def _scores(self, channel: str, query: np.ndarray, k: int) -> tuple[np.ndarray, np.ndarray]:
        matrix = self.vectors[channel]
        n = matrix.shape[0]
        k = min(k, n)
        if n == 0 or k == 0:
            return np.array([]), np.array([], dtype=int)
        if faiss is not None:
            index = self._faiss[channel]
            if index is None:
                index = faiss.IndexFlatIP(self.dim)
                index.add(np.ascontiguousarray(matrix))
                self._faiss[channel] = index
            scores, ids = index.search(query.reshape(1, -1).astype(np.float32), k)
            return scores[0], ids[0]
        sims = matrix @ query
        ids = np.argpartition(-sims, k - 1)[:k]
        ids = ids[np.argsort(-sims[ids])]
        return sims[ids], ids

    def search(self, channel: str, query: np.ndarray, entity_type: str, k: int = 100) -> list[Hit]:
        """Top-k hits of one entity type in one channel (oversamples then filters by type)."""
        with self.lock:
            total = self.vectors[channel].shape[0]
            fetch = min(total, max(k * 4, 200))
            while True:
                scores, ids = self._scores(channel, query, fetch)
                hits = [
                    Hit(float(s), m["entity_type"], m["entity_id"], m["kind"], m["ts"], m["snippet"])
                    for s, i in zip(scores, ids)
                    if i >= 0 and (m := self.meta[channel][int(i)])["entity_type"] == entity_type
                ]
                if len(hits) >= k or fetch >= total:
                    return hits[:k]
                fetch = min(total, fetch * 4)

    def stats(self) -> dict:
        with self.lock:
            counts: dict[str, int] = {}
            for entry in self.entities:
                counts[entry.split(":", 1)[0]] = counts.get(entry.split(":", 1)[0], 0) + 1
            return {
                "dim": self.dim,
                "entities": counts,
                "vectors": {c: int(v.shape[0]) for c, v in self.vectors.items()},
                "backend": "faiss" if faiss is not None else "numpy",
            }


class VideoSegmentStore:
    """Persistent store for SPWA multi-frame temporal movie segment features."""

    def __init__(self, directory: str, dim: int, max_frames: int):
        self.dir = Path(directory)
        self.dim = dim
        self.max_frames = max_frames
        self.lock = threading.RLock()
        self.frames = np.zeros((0, max_frames, dim), dtype=np.float16)
        self.patches = np.zeros((0, 0, dim), dtype=np.float16)
        self.masks = np.zeros((0, max_frames), dtype=np.uint8)
        self.meta: list[dict] = []
        self.entities: dict[str, dict] = {}
        self._load()

    def _load(self) -> None:
        self.dir.mkdir(parents=True, exist_ok=True)
        frames_path = self.dir / "frames.npy"
        patches_path = self.dir / "patches.npy"
        masks_path = self.dir / "masks.npy"
        meta_path = self.dir / "meta.json"
        entities_path = self.dir / "entities.json"
        if frames_path.exists() and patches_path.exists() and masks_path.exists() and meta_path.exists():
            frames = np.load(frames_path)
            patches = np.load(patches_path)
            masks = np.load(masks_path)
            if (
                frames.ndim == 3
                and frames.shape[1] == self.max_frames
                and frames.shape[2] == self.dim
                and patches.ndim == 3
                and patches.shape[2] == self.dim
                and masks.ndim == 2
                and masks.shape[1] == self.max_frames
                and frames.shape[0] == patches.shape[0] == masks.shape[0]
            ):
                self.frames = frames.astype(np.float16)
                self.patches = patches.astype(np.float16)
                self.masks = masks.astype(np.uint8)
                self.meta = json.loads(meta_path.read_text(encoding="utf-8"))
        if entities_path.exists():
            self.entities = json.loads(entities_path.read_text(encoding="utf-8"))

    def save(self) -> None:
        with self.lock:
            self.dir.mkdir(parents=True, exist_ok=True)
            np.save(self.dir / "frames.npy", self.frames)
            np.save(self.dir / "patches.npy", self.patches)
            np.save(self.dir / "masks.npy", self.masks)
            (self.dir / "meta.json").write_text(json.dumps(self.meta, ensure_ascii=False), encoding="utf-8")
            (self.dir / "entities.json").write_text(json.dumps(self.entities), encoding="utf-8")

    def get_hash(self, movie_id: str) -> str | None:
        entry = self.entities.get(movie_id)
        return entry["hash"] if entry else None

    def replace_movie(
        self,
        movie_id: str,
        content_hash: str,
        frame_features: np.ndarray,
        patch_features: np.ndarray,
        video_masks: np.ndarray,
        segments_meta: list[dict],
    ) -> int:
        with self.lock:
            self._delete_locked(movie_id)
            count = len(segments_meta)
            if count == 0:
                self.save()
                return 0
            frames_arr = np.asarray(frame_features, dtype=np.float16)
            patches_arr = np.asarray(patch_features, dtype=np.float16)
            masks_arr = np.asarray(video_masks, dtype=np.uint8)
            if frames_arr.shape[0] != count or patches_arr.shape[0] != count or masks_arr.shape[0] != count:
                raise ValueError("SPWA segment feature arrays and metadata lengths must match")
            if self.patches.shape[0] == 0:
                self.patches = np.zeros((0, patches_arr.shape[1], self.dim), dtype=np.float16)
            elif self.patches.shape[1] != patches_arr.shape[1]:
                raise ValueError(
                    f"SPWA patch token count mismatch: store={self.patches.shape[1]}, incoming={patches_arr.shape[1]}"
                )
            self.frames = np.concatenate([self.frames, frames_arr], axis=0)
            self.patches = np.concatenate([self.patches, patches_arr], axis=0)
            self.masks = np.concatenate([self.masks, masks_arr], axis=0)
            self.meta.extend(
                {
                    "entity_type": "movie",
                    "entity_id": movie_id,
                    "start_ts": float(m["start_ts"]),
                    "end_ts": float(m["end_ts"]),
                    "ts": float(m.get("ts", m["start_ts"])),
                }
                for m in segments_meta
            )
            self.entities[movie_id] = {"hash": content_hash, "count": count}
            self.save()
            return count

    def delete_movie(self, movie_id: str) -> bool:
        with self.lock:
            existed = self._delete_locked(movie_id)
            if existed:
                self.save()
            return existed

    def _delete_locked(self, movie_id: str) -> bool:
        existed = self.entities.pop(movie_id, None) is not None
        keep = [i for i, m in enumerate(self.meta) if m.get("entity_id") != movie_id]
        if len(keep) != len(self.meta):
            if keep:
                self.frames = self.frames[keep]
                self.patches = self.patches[keep]
                self.masks = self.masks[keep]
                self.meta = [self.meta[i] for i in keep]
            else:
                patch_tokens = self.patches.shape[1]
                self.frames = np.zeros((0, self.max_frames, self.dim), dtype=np.float16)
                self.patches = np.zeros((0, patch_tokens, self.dim), dtype=np.float16)
                self.masks = np.zeros((0, self.max_frames), dtype=np.uint8)
                self.meta = []
            existed = True
        return existed

    def all_segments(self) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[dict]]:
        with self.lock:
            return (
                self.frames.astype(np.float32),
                self.patches.astype(np.float32),
                self.masks.copy(),
                [dict(m) for m in self.meta],
            )

    def stats(self) -> dict:
        with self.lock:
            return {
                "movies": len(self.entities),
                "segments": len(self.meta),
                "dim": self.dim,
                "maxFrames": self.max_frames,
            }
