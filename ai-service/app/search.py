from collections import defaultdict

from .config import Settings
from .models.base import EmbeddingModel
from .store import Hit, VectorStore
from .translation import Translator

CHANNELS = ("visual", "textual")


class SearchEngine:
    def __init__(self, model: EmbeddingModel, store: VectorStore, translator: Translator, settings: Settings):
        self.model, self.store, self.translator, self.settings = model, store, translator, settings

    def search(self, query: str, entity_type: str = "all", limit: int = 10) -> dict:
        english = self.translator.to_english(query)
        vector = self.model.embed_text([english])[0]
        types = ["movie", "blog"] if entity_type == "all" else [entity_type]
        result: dict = {"query": query, "translatedQuery": english, "model": self.model.name}
        for etype in types:
            result["movies" if etype == "movie" else "blogs"] = self._rank(vector, etype, limit)
        return result

    def _rank(self, vector, entity_type: str, limit: int) -> list[dict]:
        """Reciprocal Rank Fusion across channels.

        Image-text and text-text cosine values live on different scales, so we never compare raw
        scores across channels; we fuse their *ranks* instead.
        """
        weights = {"visual": self.settings.weight_visual, "textual": self.settings.weight_textual}
        fused: dict[str, float] = defaultdict(float)
        evidence: dict[str, list[Hit]] = defaultdict(list)
        best: dict[str, dict[str, float]] = defaultdict(dict)
        for channel in CHANNELS:
            hits = self.store.search(channel, vector, entity_type, k=200)
            seen: dict[str, float] = {}
            for hit in hits:  # hits are sorted by similarity, so first sight = best
                evidence[hit.entity_id].append(hit)
                seen.setdefault(hit.entity_id, hit.score)
            for rank, (entity_id, score) in enumerate(seen.items(), start=1):
                fused[entity_id] += weights[channel] / (self.settings.rrf_k + rank)
                best[entity_id][channel] = round(score, 4)
        ordered = sorted(fused.items(), key=lambda pair: pair[1], reverse=True)[:limit]
        results = []
        for entity_id, score in ordered:
            top = sorted(evidence[entity_id], key=lambda h: h.score, reverse=True)[:3]
            results.append(
                {
                    "id": entity_id,
                    "score": round(score, 5),
                    "channelScores": best[entity_id],
                    "evidence": [
                        {"kind": h.kind, "ts": h.ts, "snippet": h.snippet, "similarity": round(h.score, 4)}
                        for h in top
                    ],
                }
            )
        return results
