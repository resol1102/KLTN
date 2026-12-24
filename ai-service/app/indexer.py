import hashlib
import io
import logging

import numpy as np
import requests
from PIL import Image

from .chunking import chunk_words, clean_text
from .config import Settings
from .models.base import EmbeddingModel, VideoSegmentModel
from .store import VectorStore, VideoSegmentStore
from .transcripts import fetch_youtube_transcript, segments_from_plain_text
from .translation import Translator
from .video import trailer_keyframes, youtube_id

log = logging.getLogger("ai.indexer")
_MAX_IMAGE_BYTES = 5 * 1024 * 1024


def _hash(*parts: str) -> str:
    return hashlib.sha256("\x1f".join(parts).encode("utf-8")).hexdigest()


def download_image(url: str) -> Image.Image | None:
    if not url.lower().startswith(("http://", "https://")):
        return None
    try:
        response = requests.get(url, timeout=15, stream=True, headers={"User-Agent": "HDmoVie-ai-service"})
        response.raise_for_status()
        data = response.raw.read(_MAX_IMAGE_BYTES + 1, decode_content=True)
        if len(data) > _MAX_IMAGE_BYTES:
            return None
        return Image.open(io.BytesIO(data)).convert("RGB")
    except Exception as error:
        log.warning("image skipped (%s): %s", url[:80], error)
        return None


class Indexer:
    def __init__(
        self,
        model: EmbeddingModel,
        store: VectorStore,
        translator: Translator,
        settings: Settings,
        spwa_model: VideoSegmentModel | None = None,
        spwa_store: VideoSegmentStore | None = None,
    ):
        self.model, self.store, self.translator, self.settings = model, store, translator, settings
        self.spwa_model = spwa_model
        self.spwa_store = spwa_store

    def _build_temporal_segments(
        self, frames: list[tuple[float, Image.Image]]
    ) -> list[tuple[float, float, list[Image.Image]]]:
        if not frames or self.spwa_model is None:
            return []
        window = max(1, self.spwa_model.max_frames)
        stride = max(1, self.settings.spwa_segment_stride)
        max_segments = max(1, self.settings.spwa_max_segments)
        if len(frames) <= window:
            return [(frames[0][0], frames[-1][0], [image for _, image in frames])]

        segments: list[tuple[float, float, list[Image.Image]]] = []
        for start in range(0, len(frames), stride):
            chunk = frames[start : start + window]
            if not chunk:
                break
            segments.append((chunk[0][0], chunk[-1][0], [image for _, image in chunk]))
            if start + window >= len(frames):
                break

        if len(segments) > max_segments:
            indices = np.linspace(0, len(segments) - 1, max_segments, dtype=int)
            segments = [segments[int(i)] for i in indices]
        return segments

    # ---- helpers -----------------------------------------------------------------------
    def _text_items(self, kind: str, chunks: list[tuple[float | None, str]]) -> list[dict]:
        """chunks: [(ts, english_text)] -> items. Snippet is the english chunk actually embedded."""
        if not chunks:
            return []
        vectors = self.model.embed_text([text for _, text in chunks])
        return [
            {"kind": kind, "vector": vector, "ts": ts, "snippet": text}
            for (ts, text), vector in zip(chunks, vectors)
        ]

    def _transcript_chunks(self, segments: list[tuple[float, str]]) -> list[tuple[float | None, str]]:
        """Group caption segments into ~20 word windows keeping the start timestamp."""
        windows: list[tuple[float | None, str]] = []
        current: list[str] = []
        start: float | None = None
        for seg_start, text in segments:
            text = clean_text(text)
            if not text:
                continue
            if seg_start < 0:  # untimed plain text
                windows.extend((None, chunk) for chunk in chunk_words(text))
                continue
            if not current:
                start = seg_start
            current.append(text)
            if sum(len(part.split()) for part in current) >= 20:
                windows.append((start, " ".join(current)))
                current = []
        if current:
            windows.append((start, " ".join(current)))
        return windows[: self.settings.max_transcript_chunks]

    # ---- blogs -------------------------------------------------------------------------
    def index_blog(self, blog_id: str, text: str, image_urls: list[str], tags: list[str], force: bool = False) -> dict:
        urls = [u for u in image_urls if u][: self.settings.max_blog_images]
        content_hash = _hash(text or "", ",".join(tags), ",".join(urls))
        if not force and self.store.get_hash("blog", blog_id) == content_hash:
            return {"status": "skipped", "reason": "unchanged"}

        body = clean_text(f"{' '.join(tags)}. {text}" if tags else text)
        english = self.translator.to_english(body[:3500])
        items = self._text_items("text", [(None, c) for c in chunk_words(english)[:12]])

        images = [img for img in (download_image(u) for u in urls) if img is not None]
        if images:
            vectors = self.model.embed_images(images)
            items += [{"kind": "image", "vector": v, "snippet": None} for v in vectors]

        if not items:
            self.store.delete_entity("blog", blog_id)
            return {"status": "skipped", "reason": "no indexable content"}
        count = self.store.replace_entity("blog", blog_id, content_hash, items)
        return {"status": "indexed", "vectors": count}

    # ---- movies ------------------------------------------------------------------------
    def index_movie(
        self,
        movie_id: str,
        title: str,
        description: str,
        trailer_url: str | None,
        transcript: str | None,
        force: bool = False,
    ) -> dict:
        content_hash = _hash(title or "", description or "", trailer_url or "", transcript or "")
        spwa_enabled = self.spwa_model is not None and self.spwa_store is not None
        pe_unchanged = self.store.get_hash("movie", movie_id) == content_hash
        spwa_unchanged = (not spwa_enabled) or (self.spwa_store.get_hash(movie_id) == content_hash)
        if not force and pe_unchanged and spwa_unchanged:
            return {"status": "skipped", "reason": "unchanged"}

        warnings: list[str] = []
        items: list[dict] = []
        spwa_count = 0

        overview = self.translator.to_english(clean_text(f"{title}. {description}")[:3500])
        items += self._text_items("description", [(None, c) for c in chunk_words(overview)[:12]])

        video_id = youtube_id(trailer_url) if trailer_url else None
        segments = fetch_youtube_transcript(video_id) if video_id else []
        if not segments and transcript:
            segments = segments_from_plain_text(transcript)
        chunks = [(ts, self.translator.to_english(text)) for ts, text in self._transcript_chunks(segments)]
        items += self._text_items("transcript", chunks)
        if not chunks:
            warnings.append("no transcript")

        if trailer_url:
            try:
                frames = trailer_keyframes(trailer_url, self.settings.keyframe_every_sec, self.settings.max_keyframes)
                items += self._keyframe_items(frames)
                if spwa_enabled and frames:
                    try:
                        temporal = self._build_temporal_segments(frames)
                        if temporal:
                            encoded = self.spwa_model.encode_video_segments([seg_imgs for _, _, seg_imgs in temporal])
                            seg_meta = [
                                {"start_ts": start_ts, "end_ts": end_ts, "ts": start_ts}
                                for start_ts, end_ts, _ in temporal
                            ]
                            spwa_count = self.spwa_store.replace_movie(
                                movie_id,
                                content_hash,
                                encoded["frame_features"],
                                encoded["patch_features"],
                                encoded["video_masks"],
                                seg_meta,
                            )
                        else:
                            self.spwa_store.delete_movie(movie_id)
                    except Exception as spwa_error:  # SPWA failure must not drop PE-Core vectors
                        log.warning("SPWA segment indexing failed for %s: %s", movie_id, spwa_error)
                        warnings.append(f"spwa failed: {str(spwa_error)[:120]}")
                        self.spwa_store.delete_movie(movie_id)
                elif spwa_enabled:
                    self.spwa_store.delete_movie(movie_id)
            except Exception as error:  # download/ffmpeg problems must not lose the text vectors
                log.warning("keyframes failed for %s: %s", movie_id, error)
                warnings.append(f"keyframes failed: {str(error)[:120]}")
                if spwa_enabled:
                    self.spwa_store.delete_movie(movie_id)
        else:
            warnings.append("no trailer url")
            if spwa_enabled:
                self.spwa_store.delete_movie(movie_id)

        if not items:
            self.store.delete_entity("movie", movie_id)
            if spwa_enabled:
                self.spwa_store.delete_movie(movie_id)
            return {"status": "skipped", "reason": "no indexable content", "warnings": warnings}
        count = self.store.replace_entity("movie", movie_id, content_hash, items)
        return {"status": "indexed", "vectors": count, "spwaSegments": spwa_count, "warnings": warnings}

    def _keyframe_items(self, frames: list[tuple[float, Image.Image]]) -> list[dict]:
        if not frames:
            return []
        vectors = self.model.embed_images([image for _, image in frames])
        kept: list[dict] = []
        last: np.ndarray | None = None
        for (ts, _), vector in zip(frames, vectors):
            if last is not None and float(last @ vector) >= self.settings.keyframe_dedup_sim:
                continue  # near-identical to previous kept frame (static shot)
            kept.append({"kind": "keyframe", "vector": vector, "ts": ts, "snippet": None})
            last = vector
        return kept
