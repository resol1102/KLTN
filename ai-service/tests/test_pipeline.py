"""Plumbing tests with the dummy model (no GPU, no network). Run: pytest ai-service/tests"""
import numpy as np
from PIL import Image

from app.config import Settings
from app.indexer import Indexer
from app.models import create_spwa_model
from app.models.dummy import DummyModel
from app.models.spwa import DummySPWAModel
from app.search import SearchEngine
from app.store import VectorStore, VideoSegmentStore
from app.translation import Translator
from app import indexer as indexer_module


def make(tmp_path):
    settings = Settings(translator="none", keyframe_dedup_sim=0.97)
    model = DummyModel()
    store = VectorStore(str(tmp_path), model.dim)
    translator = Translator("none")
    return Indexer(model, store, translator, settings), SearchEngine(model, store, translator, settings), store


def solid(color):
    return Image.new("RGB", (64, 64), color)


def test_text_retrieval_and_rrf(tmp_path, monkeypatch):
    indexer, engine, store = make(tmp_path)
    monkeypatch.setattr(indexer_module, "fetch_youtube_transcript", lambda _id: [(3.0, "we must escape the burning city before dawn")])
    monkeypatch.setattr(indexer_module, "trailer_keyframes", lambda *a, **k: [(2.0, solid((250, 10, 10))), (6.0, solid((250, 12, 12))), (10.0, solid((10, 10, 250)))])

    r = indexer.index_movie("m1", "Inferno", "a thriller about a burning city", "https://youtu.be/abcdefghijk", None)
    assert r["status"] == "indexed"
    indexer.index_movie("m2", "Love Story", "a gentle romance by the sea", None, None)
    indexer.index_blog("b1", "I loved the burning city scenes in Inferno", [], ["thriller"])
    indexer.index_blog("b2", "Great pasta recipe for sunday", [], [])

    out = engine.search("burning city escape", "all", 5)
    assert out["movies"][0]["id"] == "m1"
    assert out["blogs"][0]["id"] == "b1"
    assert out["movies"][0]["evidence"], "evidence must be returned"

    # static neighbouring red frames are de-duplicated: 2 keyframes kept, not 3
    assert sum(1 for m in store.meta["visual"] if m["entity_id"] == "m1") == 2


def test_idempotent_and_reindex_and_delete(tmp_path):
    indexer, _, store = make(tmp_path)
    assert indexer.index_blog("b1", "hello world", [], [])["status"] == "indexed"
    assert indexer.index_blog("b1", "hello world", [], [])["status"] == "skipped"
    assert indexer.index_blog("b1", "hello changed world", [], [])["status"] == "indexed"
    assert store.stats()["entities"]["blog"] == 1
    assert store.delete_entity("blog", "b1") is True
    assert store.stats()["vectors"] == {"visual": 0, "textual": 0}


def test_persistence(tmp_path):
    indexer, engine, _ = make(tmp_path)
    indexer.index_blog("b1", "ocean sunset photography", [], [])
    reopened = VectorStore(str(tmp_path), DummyModel.dim)
    assert reopened.stats()["entities"]["blog"] == 1


def test_search_filters_by_type(tmp_path):
    indexer, engine, _ = make(tmp_path)
    indexer.index_movie("m1", "Space", "astronauts in space", None, None)
    indexer.index_blog("b1", "astronauts in space are cool", [], [])
    only_blogs = engine.search("astronauts in space", "blog", 5)
    assert "movies" not in only_blogs and only_blogs["blogs"][0]["id"] == "b1"


def make_dual(tmp_path, max_frames=6, stride=4, max_segments=8):
    settings = Settings(
        translator="none",
        keyframe_dedup_sim=0.97,
        spwa_max_frames=max_frames,
        spwa_segment_stride=stride,
        spwa_max_segments=max_segments,
    )
    model = DummyModel()
    store = VectorStore(str(tmp_path / "pe"), model.dim)
    spwa_model = DummySPWAModel(max_frames=max_frames, max_words=settings.spwa_max_words)
    spwa_store = VideoSegmentStore(str(tmp_path / "spwa"), spwa_model.dim, spwa_model.max_frames)
    translator = Translator("none")
    indexer = Indexer(model, store, translator, settings, spwa_model=spwa_model, spwa_store=spwa_store)
    engine = SearchEngine(model, store, translator, settings, spwa_model=spwa_model, spwa_store=spwa_store)
    return indexer, engine, store, spwa_model, spwa_store


def test_dual_model_spwa_indexing_and_rrf(tmp_path, monkeypatch):
    indexer, engine, _, spwa_model, spwa_store = make_dual(tmp_path)
    frames = [(float(i * 4 + 2), solid(((i * 30) % 255, 20, 200))) for i in range(14)]
    monkeypatch.setattr(indexer_module, "fetch_youtube_transcript", lambda _id: [(3.0, "we must escape the burning city before dawn")])
    monkeypatch.setattr(indexer_module, "trailer_keyframes", lambda *a, **k: frames)
    monkeypatch.setattr(indexer_module, "download_image", lambda _url: solid((20, 200, 40)))

    r1 = indexer.index_movie("m1", "Inferno", "a thriller about a burning city", "https://youtu.be/abcdefghijk", None)
    assert r1["status"] == "indexed"
    assert r1["spwaSegments"] >= 2
    r2 = indexer.index_movie("m2", "Love Story", "a gentle romance by the sea", None, None)
    assert r2["spwaSegments"] == 0
    indexer.index_blog("b1", "I loved the burning city scenes in Inferno", ["https://example.com/a.jpg"], ["thriller"])

    assert spwa_store.stats()["movies"] == 1
    assert spwa_store.stats()["segments"] == r1["spwaSegments"]

    # Simulate large-scale SPWA logits (e.g., 100.0) to verify fair per-channel evidence selection
    monkeypatch.setattr(spwa_model, "score_segments", lambda q, f, p, m, batch_size=64: np.full((len(f),), 100.0, dtype=np.float32))

    out = engine.search("burning city escape", "all", 5)
    assert out["spwaModel"] == "dummy-spwa-v1"
    m1 = next(m for m in out["movies"] if m["id"] == "m1")
    assert set(m1["channelScores"].keys()) == {"visual", "textual", "spwa"}
    ev_kinds = {e["kind"] for e in m1["evidence"]}
    assert "video_segment" in ev_kinds
    assert len(ev_kinds & {"keyframe", "transcript", "description"}) >= 1

    seg_ev = next(e for e in m1["evidence"] if e["kind"] == "video_segment")
    assert seg_ev["snippet"] and "-" in seg_ev["snippet"]

    b1 = out["blogs"][0]
    assert b1["id"] == "b1"
    assert "spwa" not in b1["channelScores"]


def test_spwa_store_persistence_idempotency_and_delete(tmp_path, monkeypatch):
    indexer, _, store, spwa_model, spwa_store = make_dual(tmp_path)
    frames = [(float(i * 4 + 2), solid((200, 10, 10))) for i in range(8)]
    monkeypatch.setattr(indexer_module, "fetch_youtube_transcript", lambda _id: [(2.0, "night chase scene")])
    monkeypatch.setattr(indexer_module, "trailer_keyframes", lambda *a, **k: frames)

    first = indexer.index_movie("m1", "Chase", "fast night chase", "https://youtu.be/abcdefghijk", None)
    assert first["status"] == "indexed"
    assert first["spwaSegments"] == 2

    second = indexer.index_movie("m1", "Chase", "fast night chase", "https://youtu.be/abcdefghijk", None)
    assert second == {"status": "skipped", "reason": "unchanged"}

    changed = indexer.index_movie("m1", "Chase Updated", "fast night chase", "https://youtu.be/abcdefghijk", None)
    assert changed["status"] == "indexed"

    reopened = VideoSegmentStore(str(tmp_path / "spwa"), spwa_model.dim, spwa_model.max_frames)
    assert reopened.stats()["movies"] == 1
    assert reopened.stats()["segments"] == 2
    fr, pa, ma, meta = reopened.all_segments()
    assert fr.shape == (2, spwa_model.max_frames, spwa_model.dim)
    assert pa.shape[0] == 2 and pa.shape[2] == spwa_model.dim
    assert ma.shape == (2, spwa_model.max_frames)
    assert len(meta) == 2

    assert store.delete_entity("movie", "m1") is True
    assert reopened.delete_movie("m1") is True
    assert reopened.stats()["movies"] == 0
    assert reopened.stats()["segments"] == 0


def test_spwa_factory_and_fallback(tmp_path):
    assert isinstance(create_spwa_model(Settings(embed_model="dummy", spwa_mode="auto")), DummySPWAModel)
    assert create_spwa_model(Settings(spwa_mode="off")) is None

    indexer, engine, _ = make(tmp_path)
    indexer.index_movie("m1", "Space", "astronauts in space", None, None)
    out = engine.search("astronauts in space", "movie", 5)
    assert out["spwaModel"] is None
    assert "spwa" not in out["movies"][0]["channelScores"]


def test_spwa_failure_does_not_drop_pe_core(tmp_path, monkeypatch):
    indexer, _, store, spwa_model, spwa_store = make_dual(tmp_path)
    frames = [(2.0, solid((10, 200, 10))), (6.0, solid((200, 10, 10)))]
    monkeypatch.setattr(indexer_module, "fetch_youtube_transcript", lambda _id: [(2.0, "forest adventure")])
    monkeypatch.setattr(indexer_module, "trailer_keyframes", lambda *a, **k: frames)

    def boom(_segments):
        raise RuntimeError("cuda oom")

    monkeypatch.setattr(spwa_model, "encode_video_segments", boom)
    res = indexer.index_movie("m1", "Forest", "a forest adventure", "https://youtu.be/abcdefghijk", None)
    assert res["status"] == "indexed"
    assert res["spwaSegments"] == 0
    assert any("spwa failed:" in w for w in res["warnings"])
    assert store.stats()["entities"]["movie"] == 1
    assert spwa_store.stats()["movies"] == 0
