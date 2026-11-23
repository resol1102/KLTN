import hmac
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .config import Settings
from .indexer import Indexer
from .jobs import JobQueue
from .models import create_model
from .search import SearchEngine
from .store import VectorStore
from .translation import Translator

logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"))
state: dict = {}


def build_state(settings: Settings | None = None) -> dict:
    settings = settings or Settings()
    model = create_model(settings)
    store = VectorStore(str(Path(settings.data_dir) / settings.model_slug(model.name)), model.dim)
    translator = Translator(settings.translator)
    return {
        "settings": settings,
        "model": model,
        "store": store,
        "indexer": Indexer(model, store, translator, settings),
        "engine": SearchEngine(model, store, translator, settings),
        "jobs": JobQueue(),
    }


@asynccontextmanager
async def lifespan(_: FastAPI):
    state.update(build_state())
    yield


app = FastAPI(title="HDmoVie AI Search Service", lifespan=lifespan)


def require_key(x_api_key: str | None = Header(default=None)) -> None:
    expected = state["settings"].api_key
    if expected and not hmac.compare_digest(x_api_key or "", expected):
        raise HTTPException(status_code=401, detail="Invalid API key")


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    type: Literal["all", "movie", "blog"] = "all"
    limit: int = Field(default=10, ge=1, le=50)


class IndexMovieRequest(BaseModel):
    movieId: str
    title: str = ""
    description: str = ""
    trailerUrl: str | None = None
    transcript: str | None = None
    force: bool = False


class IndexBlogRequest(BaseModel):
    blogId: str
    text: str = ""
    imageUrls: list[str] = []
    tags: list[str] = []
    force: bool = False


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "model": state["model"].name, "pendingJobs": state["jobs"].pending()}


@app.get("/stats", dependencies=[Depends(require_key)])
def stats() -> dict:
    return {"model": state["model"].name, **state["store"].stats(), "pendingJobs": state["jobs"].pending()}


@app.post("/search", dependencies=[Depends(require_key)])
def search(request: SearchRequest) -> dict:
    return state["engine"].search(request.query, request.type, request.limit)


@app.post("/index/movie", status_code=202, dependencies=[Depends(require_key)])
def index_movie(request: IndexMovieRequest) -> dict:
    indexer: Indexer = state["indexer"]
    job_id = state["jobs"].submit(
        f"movie:{request.movieId}",
        lambda: indexer.index_movie(
            request.movieId, request.title, request.description, request.trailerUrl, request.transcript, request.force
        ),
    )
    return {"jobId": job_id}


@app.post("/index/blog", status_code=202, dependencies=[Depends(require_key)])
def index_blog(request: IndexBlogRequest) -> dict:
    indexer: Indexer = state["indexer"]
    job_id = state["jobs"].submit(
        f"blog:{request.blogId}",
        lambda: indexer.index_blog(request.blogId, request.text, request.imageUrls, request.tags, request.force),
    )
    return {"jobId": job_id}


@app.delete("/index/{entity_type}/{entity_id}", dependencies=[Depends(require_key)])
def delete_entity(entity_type: Literal["movie", "blog"], entity_id: str) -> dict:
    return {"deleted": state["store"].delete_entity(entity_type, entity_id)}


@app.get("/jobs/{job_id}", dependencies=[Depends(require_key)])
def get_job(job_id: str) -> dict:
    job = state["jobs"].get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job
