# HDmoVie AI Search Service

Python (FastAPI) service implementing the dual-model **SPWA + Meta Perception Encoder (PE-Core)**
multimodal ingestion and retrieval pipeline. It turns **movie trailers (temporal video segments +
keyframes + transcripts + synopsis)** and **blogs (text + images)** into searchable visual, textual,
and video-segment channels to answer descriptive queries (scene / mood / dialogue / theme).

```
React FE ──► Node backend  GET /api/ai-search ──► ai-service  POST /search
              (auth, DB, filters)                  (SPWA + PE-Core + faiss index)
n8n / cron ─► Node  POST /api/internal/ai-search/sync ─► ai-service POST /index/*  (background queue)
```

The frontend never talks to this service. The Node backend holds the API key, hydrates results from MySQL
and drops hidden/violated/deleted blogs.

## How it works
- **Indexing** (`app/indexer.py`): every entity becomes *many* vectors.
  - Movie: synopsis chunks, trailer transcript chunks (with timestamps), trailer keyframes (every
    `KEYFRAME_EVERY_SEC`, near-duplicate frames dropped) for PE-Core `visual`/`textual` FAISS channels,
    plus sliding-window multi-frame temporal segments (`SPWA_MAX_FRAMES`, stride `SPWA_SEGMENT_STRIDE`,
    capped at `SPWA_MAX_SEGMENTS`) encoded with **SPWA (`UCoFiA`)** into `VideoSegmentStore`.
  - Blog: text chunks + up to `MAX_BLOG_IMAGES` images (PE-Core `visual`/`textual` channels only).
  - Indexing is idempotent (content hash checked across both stores) – re-sending unchanged items is a no-op unless `force`.
- **Language**: PE-Core and SPWA text towers are English-only. Queries, blog text, synopsis and non-English
  transcripts are language-detected and translated to English (`app/translation.py`, provider via
  `TRANSLATOR_PROVIDER`).
- **Chunking**: PE text tower reads only 32 tokens (B/L), so text is cut into ~22-word chunks.
- **Retrieval** (`app/search.py`): the query is translated once and encoded with PE-Core text (and SPWA text
  for movie search). The *visual* channel (keyframes, images), *textual* channel (transcripts, text,
  synopsis), and optional *spwa* video-segment channel are ranked independently and fused with **Stage-1
  Weighted Reciprocal Rank Fusion** (`WEIGHT_SPWA`, `WEIGHT_VISUAL`, `WEIGHT_TEXTUAL`, `RRF_K`), because
  image-text, text-text, and SPWA logit scores live on different scales. Evidence is selected fairly per
  channel (timestamps / `mm:ss-mm:ss` segment ranges / dialogue snippets).
- **SPWA configuration**: control via `SPWA_MODE` (`auto` | `spwa` | `dummy` | `off`), optional fine-tuned
  checkpoint `SPWA_MODEL_PATH`, `SPWA_CLIP_NAME` (default `ViT-B/32`), `SPWA_MAX_FRAMES=12`,
  `SPWA_SEGMENT_STRIDE=6`, `SPWA_MAX_SEGMENTS=8`, `SPWA_BATCH_SIZE=64`, and `WEIGHT_SPWA=1.0`.
  When `SPWA_MODE=auto` cannot load PyTorch/CLIP (or `SPWA_MODE=off`), the service gracefully falls back
  to the 2-channel PE-Core pipeline.
- **Swapping the model**: set `AI_EMBED_MODEL`. Each model gets its own index folder
  (`data/<model-name>/`), so switching = new empty index → run a forced sync.
  Custom model: `AI_EMBED_MODEL=custom:my_pkg.my_module:MyModel`; the class needs `name`, `dim`,
  `embed_text(list[str])`, `embed_images(list[PIL.Image])` returning L2-normalised float32 arrays in a
  shared text/image space (see `app/models/base.py`).

## Install (GPU host / Kaggle / Colab)
```bash
# Python 3.12 (PyTorch 2.5 does not support 3.14)
python -m venv .venv && source .venv/bin/activate
pip install torch==2.5.1 torchvision==0.20.1 --index-url https://download.pytorch.org/whl/cu124   # or cpu
pip install git+https://github.com/facebookresearch/perception_models.git   # provides `core.vision_encoder`
pip install -r requirements.txt
cp .env.example .env   # set AI_SERVICE_API_KEY, AI_DATA_DIR ...
uvicorn app.main:app --host 0.0.0.0 --port 8000
```
No NVIDIA GPU? keep `PE_CORE_CONFIG=PE-Core-B16-224` and `AI_DEVICE=cpu` (slower indexing, fine for queries).
Smoke test without the model: `AI_EMBED_MODEL=dummy` (non-semantic, plumbing only) and `pytest`.

### Kaggle / Colab
- Use a persistent `AI_DATA_DIR` (Colab: mount Google Drive; Kaggle: save the `data/` output) – the vector
  index lives on disk and is lost with the VM otherwise.
- Expose port 8000 with a tunnel (`cloudflared tunnel --url http://localhost:8000` or ngrok) and put the
  public URL in the Node `.env` as `AI_SERVICE_URL`. Always keep `AI_SERVICE_API_KEY` set.

## Node backend `.env`
```
AI_SERVICE_URL=https://<your-host-or-tunnel>
AI_SERVICE_API_KEY=<same as the service>
AI_SEARCH_JOB_TOKEN=<random secret for n8n>
```
Blog create/edit/delete and movie create/update trigger indexing automatically (fire-and-forget).
If `AI_SERVICE_URL` is empty the feature is simply off.

## Automating with n8n
1. **Initial / periodic sync**: Cron node → HTTP Request
   `POST https://<backend>/api/internal/ai-search/sync`, header `Authorization: Bearer <AI_SEARCH_JOB_TOKEN>`,
   body `{"type":"all","force":false}`. Unchanged items are skipped, so running it hourly is cheap.
2. Trailer download + keyframe extraction + embedding all run inside the service's single-worker
   queue; poll `GET /stats` (`pendingJobs`) if a workflow needs to wait.

## API (all except /health need `X-API-Key`)
| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | liveness + model name |
| GET | `/stats` | vectors/entities per type, backend (faiss/numpy), pending jobs |
| POST | `/search` | `{query, type: all\|movie\|blog, limit}` |
| POST | `/index/movie` | `{movieId, title, description, trailerUrl, transcript?, force?}` → 202 `{jobId}` |
| POST | `/index/blog` | `{blogId, text, imageUrls[], tags[], force?}` → 202 `{jobId}` |
| DELETE | `/index/{movie\|blog}/{id}` | remove an entity |
| GET | `/jobs/{id}` | queued / running / done / error |

## Notes
- Trailers are downloaded with `yt-dlp` and transcripts fetched with `youtube-transcript-api`. Downloading
  YouTube media sits in a grey area of YouTube's ToS – use for research/demo, and prefer your own video files
  in production. If YouTube blocks datacenter IPs (common on Colab/Kaggle), indexing falls back to the
  synopsis text and the stored `movies.trailerTranscript`.
- The PE-Core loader follows the model card; it was not executed in the authoring environment (no GPU,
  no network installs), so run `uvicorn` once on the target host and check `/health` first.
