from collections import defaultdict

import numpy as np

from .config import Settings
from .models.base import EmbeddingModel, VideoSegmentModel
from .store import Hit, VectorStore, VideoSegmentStore
from .translation import Translator

CHANNELS = ("visual", "textual")


def _format_ts(seconds: float) -> str:
    total = max(0, int(seconds))
    return f"{total // 60}:{total % 60:02d}"


class SearchEngine:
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

    def search(self, query: str, entity_type: str = "all", limit: int = 10) -> dict:
        english = self.translator.to_english(query)
        vector = self.model.embed_text([english])[0]
        spwa_enabled = self.spwa_model is not None and self.spwa_store is not None
        spwa_query = (
            self.spwa_model.encode_query(english)
            if spwa_enabled and entity_type in ("all", "movie")
            else None
        )
        types = ["movie", "blog"] if entity_type == "all" else [entity_type]
        result: dict = {
            "query": query,
            "translatedQuery": english,
            "model": self.model.name,
            "spwaModel": self.spwa_model.name if self.spwa_model is not None else None,
        }
        for etype in types:
            result["movies" if etype == "movie" else "blogs"] = self._rank(vector, spwa_query, etype, limit)
        return result

    def _rank(
        self,
        vector,
        spwa_query: dict[str, np.ndarray] | None,
        entity_type: str,
        limit: int,
    ) -> list[dict]:
        """Stage-1 Weighted Reciprocal Rank Fusion across visual, textual, and optional SPWA channels.

        Image-text, text-text, and SPWA logit scores live on different scales, so we never compare
        raw scores across channels; we fuse their *ranks* instead and select evidence fairly per channel.
        """
        weights = {"visual": self.settings.weight_visual, "textual": self.settings.weight_textual}
        fused: dict[str, float] = defaultdict(float)
        all_evidence: dict[str, list[Hit]] = defaultdict(list)
        per_channel_evidence: dict[str, dict[str, Hit]] = defaultdict(dict)
        channel_contrib: dict[str, dict[str, float]] = defaultdict(dict)
        best: dict[str, dict[str, float]] = defaultdict(dict)

        for channel in CHANNELS:
            hits = self.store.search(channel, vector, entity_type, k=200)
            seen: dict[str, float] = {}
            for hit in hits:  # hits are sorted by similarity, so first sight = best
                all_evidence[hit.entity_id].append(hit)
                per_channel_evidence[hit.entity_id].setdefault(channel, hit)
                seen.setdefault(hit.entity_id, hit.score)
            for rank, (entity_id, score) in enumerate(seen.items(), start=1):
                contrib = weights[channel] / (self.settings.rrf_k + rank)
                fused[entity_id] += contrib
                channel_contrib[entity_id][channel] = contrib
                best[entity_id][channel] = round(score, 4)

        if (
            entity_type == "movie"
            and spwa_query is not None
            and self.spwa_model is not None
            and self.spwa_store is not None
        ):
            frames, patches, masks, meta = self.spwa_store.all_segments()
            if meta:
                raw_scores = self.spwa_model.score_segments(
                    spwa_query,
                    frames,
                    patches,
                    masks,
                    batch_size=self.settings.spwa_batch_size,
                )
                order = np.argsort(-raw_scores)[:200]
                seen_spwa: dict[str, float] = {}
                for idx in order:
                    m = meta[int(idx)]
                    score = float(raw_scores[int(idx)])
                    hit = Hit(
                        score=score,
                        entity_type="movie",
                        entity_id=m["entity_id"],
                        kind="video_segment",
                        ts=m["ts"],
                        snippet=f"{_format_ts(m['start_ts'])}-{_format_ts(m['end_ts'])}",
                    )
                    all_evidence[hit.entity_id].append(hit)
                    per_channel_evidence[hit.entity_id].setdefault("spwa", hit)
                    seen_spwa.setdefault(hit.entity_id, score)
                for rank, (entity_id, score) in enumerate(seen_spwa.items(), start=1):
                    contrib = self.settings.weight_spwa / (self.settings.rrf_k + rank)
                    fused[entity_id] += contrib
                    channel_contrib[entity_id]["spwa"] = contrib
                    best[entity_id]["spwa"] = round(score, 4)

        ordered = sorted(fused.items(), key=lambda pair: pair[1], reverse=True)[:limit]
        results = []
        for entity_id, score in ordered:
            chosen: list[Hit] = []
            seen_keys: set[tuple[str, float | None, str | None]] = set()
            ranked_channels = sorted(
                channel_contrib[entity_id].items(), key=lambda pair: pair[1], reverse=True
            )
            for ch, _ in ranked_channels:
                hit = per_channel_evidence[entity_id].get(ch)
                if hit is None:
                    continue
                key = (hit.kind, hit.ts, hit.snippet)
                if key not in seen_keys:
                    chosen.append(hit)
                    seen_keys.add(key)
                if len(chosen) == 3:
                    break
            if len(chosen) < 3:
                for hit in sorted(all_evidence[entity_id], key=lambda h: h.score, reverse=True):
                    key = (hit.kind, hit.ts, hit.snippet)
                    if key in seen_keys:
                        continue
                    chosen.append(hit)
                    seen_keys.add(key)
                    if len(chosen) == 3:
                        break
            results.append(
                {
                    "id": entity_id,
                    "score": round(score, 5),
                    "channelScores": best[entity_id],
                    "evidence": [
                        {"kind": h.kind, "ts": h.ts, "snippet": h.snippet, "similarity": round(h.score, 4)}
                        for h in chosen
                    ],
                }
            )
        return results
