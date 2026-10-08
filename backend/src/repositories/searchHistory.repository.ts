import { DataSource, Repository } from 'typeorm'
import { SearchHistory } from '~/models/searchHistory.model'

export class SearchHistoryRepository {
  private repository: Repository<SearchHistory>

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(SearchHistory)
  }

  async add(query: string, userId: string): Promise<void> {
    await this.repository.save(this.repository.create({ query, userId }))
  }

  async getRecent(userId: string, limit = 8): Promise<string[]> {
    const records = await this.repository.find({ where: { userId }, order: { createdAt: 'DESC' }, take: 50 })
    const unique = new Map<string, string>()
    for (const record of records) {
      const key = record.query.toLocaleLowerCase()
      if (!unique.has(key)) unique.set(key, record.query)
      if (unique.size >= limit) break
    }
    return [...unique.values()]
  }

  async getTrending(since: Date, limit = 8): Promise<{ query: string; count: number }[]> {
    const rows = await this.repository
      .createQueryBuilder('history')
      .select('history.query', 'query')
      .addSelect('COUNT(*)', 'count')
      .where('history.createdAt >= :since', { since })
      .groupBy('history.query')
      .orderBy('count', 'DESC')
      .addOrderBy('history.query', 'ASC')
      .limit(limit)
      .getRawMany<{ query: string; count: string }>()
    return rows.map((row) => ({ query: row.query, count: Number(row.count) }))
  }
}
