import dotenv from 'dotenv'

dotenv.config()

export interface EmbeddingProvider {
  readonly provider: string
  readonly model: string
  embed(texts: string[]): Promise<number[][]>
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly provider = 'gemini'
  readonly model: string
  private readonly apiKey: string
  private readonly dimensions: number
  private readonly baseUrl: string

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.apiKey = env.GEMINI_API_KEY ?? ''
    this.model = env.GEMINI_EMBEDDING_MODEL ?? 'gemini-embedding-001'
    this.dimensions = Number(env.GEMINI_EMBEDDING_DIMENSIONS ?? 768)
    this.baseUrl = (env.GEMINI_API_BASE_URL ?? 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '')
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (!this.apiKey) throw new Error('GEMINI_API_KEY is not configured')
    if (texts.length === 0) return []

    const modelPath = this.model.startsWith('models/') ? this.model : `models/${this.model}`
    const requests = texts.map((text) => ({
      model: modelPath,
      content: { parts: [{ text: text.slice(0, 12000) }] },
      embedContentConfig: { taskType: 'CLUSTERING', outputDimensionality: this.dimensions },
    }))
    const url = `${this.baseUrl}/${modelPath}:batchEmbedContents`

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify({ requests }),
          signal: AbortSignal.timeout(45000),
        })
        if (!response.ok) {
          const errorBody = await response.text()
          if ((response.status === 429 || response.status >= 500) && attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt))
            continue
          }
          throw new Error(`Gemini embedding request failed (${response.status}): ${errorBody.slice(0, 500)}`)
        }
        const payload = (await response.json()) as { embeddings?: { values?: number[] }[] }
        const vectors = payload.embeddings?.map((embedding) => embedding.values ?? []) ?? []
        if (vectors.length !== texts.length || vectors.some((vector) => vector.length === 0)) {
          throw new Error('Gemini returned an incomplete embedding batch')
        }
        return vectors
      } catch (error) {
        if (attempt >= 2 || (error instanceof Error && error.message.startsWith('Gemini embedding request failed'))) {
          throw error
        }
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt))
      }
    }
    throw new Error('Gemini embedding request failed after retries')
  }
}

export function createEmbeddingProvider(): EmbeddingProvider {
  const provider = (process.env.TRENDING_EMBEDDING_PROVIDER ?? 'gemini').toLowerCase()
  if (provider === 'gemini') return new GeminiEmbeddingProvider()
  throw new Error(`Unsupported TRENDING_EMBEDDING_PROVIDER: ${provider}`)
}
