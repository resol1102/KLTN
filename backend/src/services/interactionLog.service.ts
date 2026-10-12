import { DataSource } from 'typeorm'

export type InteractionAction = 'VIEW' | 'COMMENT' | 'LIKE' | 'UNLIKE'
export type InteractionTarget = 'MOVIE' | 'BLOG'

export class InteractionLogService {
  constructor(private readonly dataSource: DataSource) {}

  async record(input: {
    action: InteractionAction
    targetType: InteractionTarget
    targetId: string
    userId?: string
    sessionId?: string
  }): Promise<void> {
    if (!input.userId && !input.sessionId) return

    // Count detail views at most once per actor and item in a 30-minute window.
    if (input.action === 'VIEW') {
      const actorColumn = input.userId ? 'userId' : 'sessionId'
      const actorValue = input.userId ?? input.sessionId
      const existing = await this.dataSource.query(
        `SELECT id FROM interaction_logs
         WHERE action = 'VIEW' AND targetType = ? AND targetId = ? AND ${actorColumn} = ?
           AND createdAt >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 MINUTE)
         LIMIT 1`,
        [input.targetType, input.targetId, actorValue],
      )
      if (existing.length > 0) return
    }

    await this.dataSource.query(
      `INSERT INTO interaction_logs (id, userId, sessionId, action, targetType, targetId, createdAt)
       VALUES (UUID(), ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [input.userId ?? null, input.sessionId ?? null, input.action, input.targetType, input.targetId],
    )
  }

  async recordSafely(input: Parameters<InteractionLogService['record']>[0]): Promise<void> {
    try {
      await this.record(input)
    } catch (error) {
      // Tracking must never make a successful user action fail.
      console.error('Could not record interaction log:', error)
    }
  }
}
