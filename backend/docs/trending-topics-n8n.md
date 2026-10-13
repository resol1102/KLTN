# Trending topics refresh with n8n

The backend exposes `POST /api/internal/trending/topics/rebuild` for a scheduled refresh. It clusters blogs with embeddings, extracts TF-IDF keywords, then asks the configured topic label provider for a concise display name. Keep its bearer token in n8n credentials; never put the secret in an exported workflow or commit it to the repository.

## Configure the workflow

1. Add a **Schedule Trigger** node and set it to run every 6 hours.
2. Connect an **HTTP Request** node using `POST` and the full URL `https://<backend-host>/api/internal/trending/topics/rebuild` (use the local backend URL during development).
3. Set the authentication to **Generic Credential Type → Header Auth**. Use header name `Authorization` and value `Bearer <TRENDING_JOB_TOKEN>` via an n8n credential.
4. Set the response format to JSON, then activate the workflow.
5. Keep the n8n credential value equal to the backend's `TRENDING_JOB_TOKEN`. If the backend returns `409`, a rebuild is already running; do not start another one. A `503` means the token is not configured on the backend.

The endpoint rebuilds a seven-day topic snapshot. A failed run leaves the previous completed snapshot available to readers. n8n can later add monitoring and other scheduled project workflows without changing the public topic endpoints.

## One-time setup

1. Copy the empty keys from `.env.example` into the backend's local `.env` and supply a newly generated Gemini API key and a long random job token. `TRENDING_TOPIC_LABEL_PROVIDER` and `GEMINI_TOPIC_LABEL_MODEL` select the label model. The label provider is an interface so a local model can be plugged in later; if Gemini naming fails, TF-IDF labels remain as a fallback.
2. Run `npm run migration:run` once to create the embedding cache and topic snapshot tables.
3. Start the backend and trigger the workflow manually once to check the API credential and response.
