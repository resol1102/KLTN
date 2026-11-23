"""Plumbing tests with the dummy model (no GPU, no network). Run: pytest ai-service/tests"""
import numpy as np
from PIL import Image

from app.config import Settings
from app.indexer import Indexer
from app.models.dummy import DummyModel
from app.search import SearchEngine
from app.store import VectorStore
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
