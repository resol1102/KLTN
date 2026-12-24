import { createHash, randomUUID } from 'crypto'
import { DataSource } from 'typeorm'
import { createEmbeddingProvider, EmbeddingProvider } from '~/services/embedding/embeddingProvider'
import { createTopicLabelProvider, TopicLabelProvider } from '~/services/embedding/topicLabelProvider'

type BlogCandidate = { id: string; content: string; dateCreated: Date | string }
type InteractionEvent = {
  targetId: string
  action: string
  userId: string | null
  sessionId: string | null
  createdAt: Date | string
}
type TopicCluster = {
  indexes: number[]
  centroid: number[]
  coherence: number
  label: string
  keywords: string[]
  score: number
  scoreBreakdown: Record<string, number>
}

const STOP_WORDS = new Set(
  `và là của có cho với trong được những các một những này đó khi thì mà từ về như bởi tại đang đã sẽ cũng không rất hơn vào ra theo trên dưới sau trước người mình chúng tôi bạn phim bài viết nội dung review xem thể những một cái việc để nên`.split(
    ' ',
  ),
)

export class TrendingService {
  private readonly provider: EmbeddingProvider
  private readonly topicLabelProvider: TopicLabelProvider
  private readonly windowDays = Number(process.env.TRENDING_WINDOW_DAYS ?? 14)

  constructor(
    private readonly dataSource: DataSource,
    provider?: EmbeddingProvider,
    topicLabelProvider?: TopicLabelProvider,
  ) {
    this.provider = provider ?? createEmbeddingProvider()
    this.topicLabelProvider = topicLabelProvider ?? createTopicLabelProvider()
  }

  async rebuildTopics() {
    const queryRunner = this.dataSource.createQueryRunner()
    let lockHeld = false
    let runId: string | undefined
    await queryRunner.connect()
    try {
      const lockRows = (await queryRunner.query("SELECT GET_LOCK('hdmovie_trending_topics', 0) AS acquired")) as {
        acquired: number
      }[]
      if (Number(lockRows[0]?.acquired) !== 1) throw new Error('A trending topic rebuild is already running')
      lockHeld = true

      const end = new Date()
      const start = new Date(end.getTime() - this.windowDays * 24 * 60 * 60 * 1000)
      runId = randomUUID()
      await this.dataSource.query(
        `INSERT INTO trending_topic_runs (id, windowStart, windowEnd, provider, model, status, startedAt)
         VALUES (?, ?, ?, ?, ?, 'RUNNING', CURRENT_TIMESTAMP)`,
        [runId, start, end, this.provider.provider, this.provider.model],
      )

      const candidates = await this.loadCandidates(start)
      const events = await this.loadRecentEvents(start)
      const comments = await this.loadRecentComments(start)
      const engagement = this.scoreBlogEngagement(candidates, events, comments)
      const vectors = await this.getCachedEmbeddings(candidates)
      const clusters = clusterVectors(vectors)
        .map((indexes) => makeCluster(indexes, vectors, candidates, engagement))
        .filter((cluster): cluster is TopicCluster => cluster !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
      if (clusters.length) {
        try {
          const labels = await this.topicLabelProvider.labelTopics(
            clusters.map((cluster) => ({
              keywords: cluster.keywords,
              samplePosts: [...cluster.indexes]
                .sort((a, b) => (engagement[b]?.blogScore ?? 0) - (engagement[a]?.blogScore ?? 0))
                .slice(0, 3)
                .map((index) => candidates[index].content.slice(0, 700)),
            })),
          )
          labels.forEach((label, index) => {
            const normalized = label
              ?.replace(/[\r\n\t]+/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
            if (normalized && normalized.length <= 100) clusters[index].label = normalized
          })
        } catch (error) {
          console.warn('AI topic naming failed; keeping TF-IDF labels:', (error as Error).message)
        }
      }

      await this.dataSource.transaction(async (manager) => {
        for (const cluster of clusters) {
          const topicId = randomUUID()
          const representative = [...cluster.indexes].sort(
            (a, b) => (engagement[b]?.blogScore ?? 0) - (engagement[a]?.blogScore ?? 0),
          )[0]
          await manager.query(
            `INSERT INTO trending_topics (id, runId, label, score, scoreBreakdown, representativeBlogId, createdAt)
             VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
            [
              topicId,
              runId,
              cluster.label,
              cluster.score,
              JSON.stringify(cluster.scoreBreakdown),
              candidates[representative].id,
            ],
          )
          for (const [rankIndex, candidateIndex] of [...cluster.indexes]
            .sort((a, b) => (engagement[b]?.blogScore ?? 0) - (engagement[a]?.blogScore ?? 0))
            .entries()) {
            await manager.query(
              `INSERT INTO trending_topic_blogs (topicId, blogId, position, blogScore, isRepresentative)
               VALUES (?, ?, ?, ?, ?)`,
              [
                topicId,
                candidates[candidateIndex].id,
                rankIndex + 1,
                engagement[candidateIndex]?.blogScore ?? 0,
                candidateIndex === representative ? 1 : 0,
              ],
            )
          }
        }
      })

      await this.dataSource.query(
        `UPDATE trending_topic_runs SET status = 'COMPLETED', completedAt = CURRENT_TIMESTAMP WHERE id = ?`,
        [runId],
      )
      return { runId, status: 'COMPLETED', topicsCreated: clusters.length, blogsProcessed: candidates.length }
    } catch (error) {
      if (runId) {
        await this.dataSource.query(
          `UPDATE trending_topic_runs SET status = 'FAILED', error = ?, completedAt = CURRENT_TIMESTAMP WHERE id = ?`,
          [(error as Error).message.slice(0, 4000), runId],
        )
      }
      throw error
    } finally {
      if (lockHeld) await queryRunner.query("SELECT RELEASE_LOCK('hdmovie_trending_topics')")
      await queryRunner.release()
    }
  }

  async getTrendingTopics(limit = 5) {
    const runs = (await this.dataSource.query(
      `SELECT id, windowStart, windowEnd, completedAt FROM trending_topic_runs
       WHERE status = 'COMPLETED' ORDER BY completedAt DESC LIMIT 1`,
    )) as { id: string; windowStart: Date; windowEnd: Date; completedAt: Date }[]
    if (!runs.length) return { run: null, topics: [] }
    const run = runs[0]
    const topics = (await this.dataSource.query(
      `SELECT t.id, t.label, t.score, t.scoreBreakdown, t.representativeBlogId,
          COALESCE(topicBlogs.blogCount, 0) AS blogCount
       FROM trending_topics t
       LEFT JOIN (
         SELECT tb.topicId, COUNT(*) AS blogCount
         FROM trending_topic_blogs tb
         INNER JOIN blogs b ON b.id = tb.blogId AND b.status = 'PUBLISHED'
         GROUP BY tb.topicId
       ) topicBlogs ON topicBlogs.topicId = t.id
       WHERE t.runId = ?
       ORDER BY t.score DESC LIMIT ?`,
      [run.id, Math.max(1, Math.min(limit, 20))],
    )) as {
      id: string
      label: string
      score: number | string
      scoreBreakdown: unknown
      representativeBlogId: string | null
      blogCount: number | string
    }[]
    const blogIds = topics.map((topic) => topic.representativeBlogId).filter((id): id is string => Boolean(id))
    const blogMap = new Map<string, Record<string, unknown>>()
    if (blogIds.length) {
      const placeholders = blogIds.map(() => '?').join(', ')
      const blogs = (await this.dataSource.query(
        `SELECT b.id, b.content, b.dateCreated, u.id AS ownerId, u.fullName AS ownerName
         FROM blogs b LEFT JOIN registeredUsers u ON u.id = b.ownerId
         WHERE b.id IN (${placeholders}) AND b.status = 'PUBLISHED'`,
        blogIds,
      )) as { id: string; content: string; dateCreated: Date; ownerId: string; ownerName: string }[]
      for (const blog of blogs) blogMap.set(blog.id, blog)
    }
    return {
      run: { id: run.id, windowStart: run.windowStart, windowEnd: run.windowEnd, completedAt: run.completedAt },
      topics: topics.map((topic) => ({
        ...topic,
        score: Number(topic.score),
        blogCount: Number(topic.blogCount),
        scoreBreakdown: parseJson(topic.scoreBreakdown),
        representativeBlog: topic.representativeBlogId ? (blogMap.get(topic.representativeBlogId) ?? null) : null,
      })),
    }
  }

  async getTopicBlogs(topicId: string) {
    const rows = await this.dataSource.query(
      `SELECT t.id AS topicId, t.label, tb.blogId, tb.position, tb.blogScore, tb.isRepresentative,
          b.content, b.dateCreated, u.id AS ownerId, u.fullName AS ownerName
       FROM trending_topics t
       INNER JOIN trending_topic_blogs tb ON tb.topicId = t.id
       INNER JOIN blogs b ON b.id = tb.blogId
       LEFT JOIN registeredUsers u ON u.id = b.ownerId
       WHERE t.id = ? AND b.status = 'PUBLISHED'
       ORDER BY tb.position ASC`,
      [topicId],
    )
    return rows
  }

  private async loadCandidates(start: Date): Promise<BlogCandidate[]> {
    let ids = (await this.dataSource.query(
      `SELECT id FROM blogs WHERE status = 'PUBLISHED' AND dateCreated >= ?
       UNION
       SELECT il.targetId AS id FROM interaction_logs il
       INNER JOIN blogs b ON b.id = il.targetId
       WHERE il.targetType = 'BLOG' AND il.createdAt >= ? AND b.status = 'PUBLISHED'
       UNION
       SELECT c.blogId AS id FROM comments c
       INNER JOIN blogs b ON b.id = c.blogId
       WHERE c.type = 'BLOG' AND c.date >= ? AND b.status = 'PUBLISHED'`,
      [start, start, start],
    )) as { id: string }[]

    if (ids.length < 10) {
      const recent = (await this.dataSource.query(
        `SELECT id FROM blogs WHERE status = 'PUBLISHED' ORDER BY dateCreated DESC LIMIT 30`,
      )) as { id: string }[]
      const set = new Set([...ids.map((item) => item.id), ...recent.map((item) => item.id)])
      ids = [...set].map((id) => ({ id }))
    }

    if (!ids.length) return []
    const candidates: BlogCandidate[] = []
    for (let offset = 0; offset < ids.length; offset += 200) {
      const batch = ids.slice(offset, offset + 200)
      const placeholders = batch.map(() => '?').join(', ')
      const rows = (await this.dataSource.query(
        `SELECT id, content, dateCreated FROM blogs WHERE id IN (${placeholders}) AND status = 'PUBLISHED'`,
        batch.map((item) => item.id),
      )) as BlogCandidate[]
      candidates.push(...rows.filter((row) => row.content?.trim() && row.content.trim().length >= 3))
    }
    return candidates
  }

  private async loadRecentEvents(start: Date): Promise<InteractionEvent[]> {
    return this.dataSource.query(
      `SELECT targetId, action, userId, sessionId, createdAt FROM interaction_logs
       WHERE targetType = 'BLOG' AND action IN ('VIEW', 'LIKE', 'UNLIKE') AND createdAt >= ?
       ORDER BY createdAt ASC`,
      [start],
    ) as Promise<InteractionEvent[]>
  }

  private async loadRecentComments(start: Date): Promise<{ blogId: string; commentCount: number }[]> {
    const rows = (await this.dataSource.query(
      `SELECT blogId, COUNT(*) AS commentCount FROM comments
       WHERE type = 'BLOG' AND status = 'VISIBLE' AND date >= ? GROUP BY blogId`,
      [start],
    )) as { blogId: string; commentCount: string | number }[]
    return rows.map((row) => ({ blogId: row.blogId, commentCount: Number(row.commentCount) }))
  }

  private scoreBlogEngagement(
    candidates: BlogCandidate[],
    events: InteractionEvent[],
    comments: { blogId: string; commentCount: number }[],
  ) {
    const candidateIds = new Set(candidates.map((candidate) => candidate.id))
    const views = new Map<string, Set<string>>()
    const latestLikes = new Map<string, Map<string, boolean>>()
    for (const event of events) {
      if (!candidateIds.has(event.targetId)) continue
      const actor = event.userId ?? event.sessionId ?? `event:${event.targetId}`
      if (event.action === 'VIEW') {
        const values = views.get(event.targetId) ?? new Set<string>()
        values.add(actor)
        views.set(event.targetId, values)
      } else {
        const values = latestLikes.get(event.targetId) ?? new Map<string, boolean>()
        values.set(actor, event.action === 'LIKE')
        latestLikes.set(event.targetId, values)
      }
    }
    const commentCounts = new Map(comments.map((comment) => [comment.blogId, comment.commentCount]))
    const now = Date.now()
    return candidates.map((blog) => {
      const ageDays = Math.max(0, (now - new Date(blog.dateCreated).getTime()) / 86400000)
      const viewCount = views.get(blog.id)?.size ?? 0
      const commentCount = commentCounts.get(blog.id) ?? 0
      const likeCount = [...(latestLikes.get(blog.id)?.values() ?? [])].filter(Boolean).length
      const freshness = Math.exp(-ageDays / 30)
      const blogScore =
        Math.log1p(viewCount) + 3 * Math.log1p(commentCount) + 2 * Math.log1p(likeCount) + 0.5 * freshness
      return { viewCount, commentCount, likeCount, freshness, blogScore }
    })
  }

  private async getCachedEmbeddings(candidates: BlogCandidate[]): Promise<number[][]> {
    const vectors: (number[] | undefined)[] = new Array(candidates.length)
    const missing: { index: number; hash: string; text: string }[] = []
    for (const [index, candidate] of candidates.entries()) {
      const hash = createHash('sha256').update(candidate.content.trim()).digest('hex')
      const cached = (await this.dataSource.query(
        `SELECT vector FROM blog_embeddings WHERE blogId = ? AND contentHash = ? AND provider = ? AND model = ? LIMIT 1`,
        [candidate.id, hash, this.provider.provider, this.provider.model],
      )) as { vector: unknown }[]
      if (cached.length) {
        const vector = typeof cached[0].vector === 'string' ? JSON.parse(cached[0].vector) : cached[0].vector
        if (Array.isArray(vector) && vector.length > 0) vectors[index] = vector.map(Number)
        else missing.push({ index, hash, text: candidate.content })
      } else {
        missing.push({ index, hash, text: candidate.content })
      }
    }

    for (let offset = 0; offset < missing.length; offset += 16) {
      const batch = missing.slice(offset, offset + 16)
      const embedded = await this.provider.embed(batch.map((item) => item.text))
      for (let index = 0; index < batch.length; index += 1) {
        const item = batch[index]
        const vector = embedded[index]
        vectors[item.index] = vector
        await this.dataSource.query(
          `INSERT INTO blog_embeddings (id, blogId, contentHash, provider, model, dimensions, vector, createdAt)
           VALUES (UUID(), ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON DUPLICATE KEY UPDATE dimensions = VALUES(dimensions), vector = VALUES(vector), createdAt = CURRENT_TIMESTAMP`,
          [
            candidates[item.index].id,
            item.hash,
            this.provider.provider,
            this.provider.model,
            vector.length,
            JSON.stringify(vector),
          ],
        )
      }
    }
    return vectors.map((vector) => vector ?? [])
  }
}

function clusterVectors(vectors: number[][], maxClusters = 5, minSimilarity = 0.58): number[][] {
  const n = vectors.length
  if (n === 0) return []
  if (n === 1) return [[0]]

  // Agglomerative Hierarchical Clustering with Average Linkage
  let clusters: number[][] = Array.from({ length: n }, (_, i) => [i])

  while (clusters.length > 1) {
    let bestSimilarity = Number.NEGATIVE_INFINITY
    let bestI = -1
    let bestJ = -1

    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        let sumSim = 0
        let count = 0
        for (const idxA of clusters[i]) {
          for (const idxB of clusters[j]) {
            sumSim += cosine(vectors[idxA], vectors[idxB])
            count++
          }
        }
        const avgSim = sumSim / count
        if (avgSim > bestSimilarity) {
          bestSimilarity = avgSim
          bestI = i
          bestJ = j
        }
      }
    }

    // Stop merging if best similarity between remaining clusters is below threshold
    if (bestSimilarity < minSimilarity) break

    // Merge cluster bestJ into bestI
    clusters[bestI] = [...clusters[bestI], ...clusters[bestJ]]
    clusters.splice(bestJ, 1)
  }

  return clusters.filter((indexes) => indexes.length >= 1).sort((a, b) => b.length - a.length)
}

function makeCluster(
  indexes: number[],
  vectors: number[][],
  candidates: BlogCandidate[],
  engagement: ReturnType<TrendingService['scoreBlogEngagement']>,
): TopicCluster | null {
  const centroid = normalize(meanVector(indexes.map((index) => vectors[index])))
  const coherence =
    indexes.length === 1
      ? 1
      : indexes.reduce((sum, index) => sum + cosine(vectors[index], centroid), 0) / indexes.length
  if (coherence < Number(process.env.TRENDING_MIN_COHERENCE ?? 0.45)) return null

  const docs = candidates.map((candidate) => tokenize(candidate.content))
  const documentFrequency = new Map<string, number>()
  for (const tokens of docs) {
    for (const term of new Set(makeNgrams(tokens))) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1)
  }
  const topicFrequency = new Map<string, number>()
  const topicTokens = indexes.flatMap((index) => docs[index])
  for (const term of makeNgrams(topicTokens)) topicFrequency.set(term, (topicFrequency.get(term) ?? 0) + 1)
  const terms = [...topicFrequency.entries()]
    .filter(([term]) => term.length > 2 && !STOP_WORDS.has(term))
    .map(([term, frequency]) => ({
      term,
      score: frequency * Math.log((docs.length + 1) / ((documentFrequency.get(term) ?? 0) + 1)),
    }))
    .sort((a, b) => b.score - a.score)
  if (!terms.length) {
    const fallbackTokens = topicTokens.filter((token) => token.length > 2 && !STOP_WORDS.has(token))
    if (!fallbackTokens.length) return null
    terms.push({ term: fallbackTokens[0], score: 1 })
  }
  const phrase = terms.find((term) => term.term.includes(' ') && term.score >= (terms[0]?.score ?? 0) * 0.8) ?? terms[0]
  const label = phrase.term.charAt(0).toLocaleUpperCase() + phrase.term.slice(1)
  const keywords = terms.slice(0, 8).map((term) => term.term)

  const posts = indexes.length
  const interactions = indexes.reduce((sum, index) => {
    const item = engagement[index]
    return sum + item.viewCount + 3 * item.commentCount + 2 * item.likeCount
  }, 0)
  const freshness = indexes.reduce((sum, index) => sum + engagement[index].freshness, 0) / posts
  const postScore = 25 * (1 - Math.exp(-posts / 3))
  const interactionScore = 35 * (1 - Math.exp(-interactions / 10))
  const freshnessScore = 20 * freshness
  const semanticSimilarityScore = 20 * Math.max(0, Math.min(1, coherence))
  const modelScore = 0
  const score = postScore + interactionScore + freshnessScore + semanticSimilarityScore + modelScore
  return {
    indexes,
    centroid,
    coherence,
    label,
    keywords,
    score,
    scoreBreakdown: {
      posts,
      interactions,
      postScore,
      interactionScore,
      freshnessScore,
      semanticSimilarityScore,
      modelScore,
    },
  }
}

function tokenize(value: string): string[] {
  return (
    value
      .toLocaleLowerCase()
      .normalize('NFC')
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter((token) => token.length > 1) ?? []
  )
}

function makeNgrams(tokens: string[]): string[] {
  const terms = [...tokens]
  for (let index = 0; index < tokens.length - 1; index += 1) terms.push(`${tokens[index]} ${tokens[index + 1]}`)
  return terms.filter((term) => !STOP_WORDS.has(term))
}

function cosine(a: number[], b: number[]): number {
  const length = Math.min(a.length, b.length)
  let dot = 0,
    normA = 0,
    normB = 0
  for (let index = 0; index < length; index += 1) {
    dot += a[index] * b[index]
    normA += a[index] * a[index]
    normB += b[index] * b[index]
  }
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0
}

function meanVector(vectors: number[][]): number[] {
  if (!vectors.length) return []
  const result = new Array<number>(vectors[0].length).fill(0)
  for (const vector of vectors)
    for (let index = 0; index < result.length; index += 1) result[index] += vector[index] ?? 0
  return result.map((value) => value / vectors.length)
}

function normalize(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1
  return vector.map((value) => value / norm)
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}
