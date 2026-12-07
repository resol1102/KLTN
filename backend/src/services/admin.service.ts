import { DataSource } from 'typeorm'
import { Blog, BlogModerationStatus } from '~/models/blog.model'
import { RegisteredUser } from '~/models/registeredUser.model'

export type AnalyticsRange = { from: string; to: string }

export class AdminService {
  constructor(private readonly dataSource: DataSource) {}

  async listUsers(filters: { query?: string; role?: string; status?: string }) {
    const query = this.dataSource
      .getRepository(RegisteredUser)
      .createQueryBuilder('user')
      .select(['user.id', 'user.fullName', 'user.email', 'user.role', 'user.status', 'user.avatar'])
      .orderBy('user.fullName', 'ASC')

    if (filters.query?.trim()) {
      query.andWhere('(LOWER(user.fullName) LIKE LOWER(:q) OR LOWER(user.email) LIKE LOWER(:q))', {
        q: `%${filters.query.trim()}%`,
      })
    }
    if (filters.role) query.andWhere('user.role = :role', { role: filters.role })
    if (filters.status) query.andWhere('user.status = :status', { status: filters.status })

    return query.getMany()
  }

  async setUserStatus(userId: string, status: 'ACTIVE' | 'DEACTIVATED', adminId: string) {
    if (userId === adminId) throw new Error('Admins cannot deactivate their own account')

    const repository = this.dataSource.getRepository(RegisteredUser)
    const user = await repository
      .createQueryBuilder('user')
      .select('user.id', 'id')
      .addSelect('user.role', 'role')
      .where('user.id = :userId', { userId })
      .getRawOne<{ id: string; role: string }>()
    if (!user) throw new Error('User not found')
    if (user.role === 'ADMIN') throw new Error('Admin accounts cannot be changed here')

    await repository
      .createQueryBuilder()
      .update(RegisteredUser)
      .set({ status, refreshToken: null } as never)
      .where('id = :userId', { userId })
      .execute()
    return repository
      .createQueryBuilder('user')
      .select('user.id', 'id')
      .addSelect('user.fullName', 'fullName')
      .addSelect('user.email', 'email')
      .addSelect('user.role', 'role')
      .addSelect('user.status', 'status')
      .addSelect('user.avatar', 'avatar')
      .where('user.id = :userId', { userId })
      .getRawOne()
  }

  async getModerationQueue(query = '', status?: 'ALL' | BlogModerationStatus) {
    const repository = this.dataSource.getRepository(Blog)
    const builder = repository
      .createQueryBuilder('blog')
      .leftJoinAndSelect('blog.owner', 'owner')
      .leftJoinAndSelect('blog.tags', 'tags')
      .leftJoinAndSelect('blog.moderatedBy', 'moderator')
      .where('blog.status != :deletedStatus', { deletedStatus: 'DELETED' })
      .orderBy('blog.dateCreated', 'DESC')

    if (status !== 'ALL') {
      builder.andWhere('blog.moderationStatus IN (:...statuses)', {
        statuses: status ? [status] : ['PENDING', 'NEEDS_REVIEW', 'APPROVED', 'VIOLATED', 'REVIEW_FAILED'],
      })
    }

    if (query.trim()) {
      builder.andWhere(
        '(LOWER(blog.content) LIKE LOWER(:query) OR LOWER(owner.fullName) LIKE LOWER(:query) OR blog.id LIKE :query)',
        { query: `%${query.trim()}%` },
      )
    }
    return builder.getMany()
  }

  async listViolatedBlogsForChat(limit = 20) {
    return this.dataSource
      .getRepository(Blog)
      .createQueryBuilder('blog')
      .leftJoin('blog.owner', 'owner')
      .leftJoin('blog.moderatedBy', 'moderator')
      .select('blog.id', 'id')
      .addSelect('blog.content', 'content')
      .addSelect('blog.dateCreated', 'dateCreated')
      .addSelect('blog.status', 'status')
      .addSelect('blog.moderationLabel', 'moderationLabel')
      .addSelect('blog.moderationReason', 'moderationReason')
      .addSelect('owner.fullName', 'authorName')
      .addSelect('moderator.fullName', 'moderatorName')
      .where('blog.moderationStatus = :moderationStatus', { moderationStatus: 'VIOLATED' })
      .orderBy('blog.moderatedAt', 'DESC')
      .addOrderBy('blog.dateCreated', 'DESC')
      .take(limit)
      .getRawMany<{
        id: string
        content: string
        dateCreated: Date
        status: string
        moderationLabel: string | null
        moderationReason: string | null
        authorName: string | null
        moderatorName: string | null
      }>()
  }

  async findFlaggedBlogsForChat(filters: { exactContent?: string; query?: string; limit?: number }) {
    const builder = this.dataSource
      .getRepository(Blog)
      .createQueryBuilder('blog')
      .select('blog.id', 'id')
      .addSelect('blog.content', 'content')
      .addSelect('blog.status', 'status')
      .addSelect('blog.moderationLabel', 'moderationLabel')
      .addSelect('blog.moderationReason', 'moderationReason')
      .where('blog.moderationStatus = :moderationStatus', { moderationStatus: 'VIOLATED' })
      .andWhere('blog.status IN (:...statuses)', { statuses: ['HIDDEN', 'DELETED'] })
      .orderBy('blog.dateCreated', 'DESC')

    if (filters.exactContent !== undefined) {
      builder.andWhere('blog.content = :exactContent', { exactContent: filters.exactContent })
    } else if (filters.query?.trim()) {
      builder.andWhere('LOWER(blog.content) LIKE LOWER(:query)', { query: `%${filters.query.trim()}%` })
    }

    return builder.take(filters.limit ?? 20).getRawMany<{
      id: string
      content: string
      status: string
      moderationLabel: string | null
      moderationReason: string | null
    }>()
  }

  async decideModeration(blogId: string, adminId: string, decision: 'APPROVE' | 'REJECT', reason?: string) {
    const repository = this.dataSource.getRepository(Blog)
    const blog = await repository.findOne({ where: { id: blogId } })
    if (!blog) throw new Error('Blog not found')
    if (blog.status === 'DELETED') throw new Error('Blog has been deleted')
    // Admins may override any AI or earlier decision (e.g. restore an auto-hidden blog).

    const moderatedAt = new Date()
    const update =
      decision === 'APPROVE'
        ? {
            status: 'PUBLISHED',
            moderationStatus: 'APPROVED',
            moderationReason: null,
            moderatedAt,
            moderatedBy: { id: adminId },
          }
        : {
            status: 'HIDDEN',
            moderationStatus: 'VIOLATED',
            moderationReason: reason?.trim() || 'Rejected by an administrator',
            moderatedAt,
            moderatedBy: { id: adminId },
          }
    await repository.update({ id: blogId }, update as never)

    const result = await repository.findOne({ where: { id: blogId }, relations: ['owner', 'tags'] })
    return { blog: result, adminId }
  }

  async listReports(filters: { query?: string; status?: string; type?: string }) {
    const where: string[] = []
    const params: unknown[] = []
    if (filters.status) {
      where.push('r.status = ?')
      params.push(filters.status)
    }
    if (filters.type) {
      if (filters.type === 'BLOG_REPORT') {
        where.push("r.type = 'BLOG_REPORT'")
      } else if (filters.type === 'MOVIE_COMMENT') {
        where.push("r.type = 'COMMENT_REPORT' AND comment.type = 'MOVIE'")
      } else if (filters.type === 'BLOG_COMMENT') {
        where.push("r.type = 'COMMENT_REPORT' AND comment.type = 'BLOG'")
      } else {
        where.push('r.type = ?')
        params.push(filters.type)
      }
    }
    if (filters.query?.trim()) {
      where.push(
        '(r.id LIKE ? OR LOWER(reporter.fullName) LIKE LOWER(?) OR LOWER(reporter.email) LIKE LOWER(?) OR LOWER(blog.content) LIKE LOWER(?) OR LOWER(comment.content) LIKE LOWER(?))',
      )
      const search = `%${filters.query.trim()}%`
      params.push(search, search, search, search, search)
    }
    const sql = `SELECT r.id, r.type, r.reason, r.status, r.deletionReason, r.handledDate AS handledAt,
        reporter.id AS reporterId, reporter.fullName AS reporterName, reporter.email AS reporterEmail,
        blog.id AS blogId, blog.content AS blogContent,
        comment.id AS commentId, comment.content AS commentContent, comment.blogId AS commentBlogId,
        comment.movieId AS commentMovieId, comment.type AS commentType,
        COALESCE(blogOwner.id, commentOwner.id) AS contentOwnerId,
        COALESCE(blogOwner.fullName, commentOwner.fullName) AS contentOwnerName,
        COALESCE(blogOwner.email, commentOwner.email) AS contentOwnerEmail,
        targetBlog.content AS parentBlogContent, targetBlog.id AS parentBlogId,
        movie.title AS movieTitle, movie.id AS movieTargetId
      FROM reports r
      INNER JOIN registeredUsers reporter ON reporter.id = r.reporterId
      LEFT JOIN blogs blog ON blog.id = r.blogId
      LEFT JOIN comments comment ON comment.id = r.commentId
      LEFT JOIN registeredUsers blogOwner ON blogOwner.id = blog.ownerId
      LEFT JOIN registeredUsers commentOwner ON commentOwner.id = comment.userId
      LEFT JOIN blogs targetBlog ON targetBlog.id = comment.blogId
      LEFT JOIN movies movie ON movie.id = comment.movieId
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY r.status ASC, r.id DESC`
    return this.dataSource.query(sql, params)
  }

  async deleteReports(reportIds: string[]) {
    if (reportIds.length === 0) throw new Error('Select at least one report to delete')
    if (reportIds.length > 500) throw new Error('You can delete at most 500 reports at a time')
    const placeholders = reportIds.map(() => '?').join(', ')
    const result = await this.dataSource.query(`DELETE FROM reports WHERE id IN (${placeholders})`, reportIds)
    return { deletedCount: result.affectedRows ?? 0 }
  }

  async resolveReport(reportId: string, adminId: string, options: { deleteContent: boolean; reason?: string }) {
    if (options.deleteContent && !options.reason?.trim()) {
      throw new Error('A deletion reason is required when removing reported content')
    }
    return this.dataSource.transaction(async (manager) => {
      const reports = await manager.query('SELECT id, blogId, commentId FROM reports WHERE id = ? FOR UPDATE', [
        reportId,
      ])
      const report = reports[0] as { id: string; blogId: string | null; commentId: string | null } | undefined
      if (!report) throw new Error('Report not found')

      let contentOwnerId: string | null = null

      if (options.deleteContent) {
        if (report.blogId) {
          const blogRows = await manager.query('SELECT ownerId FROM blogs WHERE id = ?', [report.blogId])
          if (blogRows.length > 0) {
            contentOwnerId = blogRows[0].ownerId
          }
          await manager.query("UPDATE blogs SET status = 'DELETED' WHERE id = ?", [report.blogId])
        } else if (report.commentId) {
          const commentRows = await manager.query('SELECT userId FROM comments WHERE id = ?', [report.commentId])
          if (commentRows.length > 0) {
            contentOwnerId = commentRows[0].userId
          }
          await manager.query("UPDATE comments SET status = 'DELETED' WHERE id = ?", [report.commentId])
        }
      }
      await manager.query(
        'UPDATE reports SET status = ?, handledById = ?, handledDate = CURRENT_TIMESTAMP, deletionReason = ? WHERE id = ?',
        ['RESOLVED', adminId, options.deleteContent ? options.reason!.trim() : null, reportId],
      )

      if (options.deleteContent && contentOwnerId) {
        await manager.query(
          `INSERT INTO notifications (id, time, status, type, ownerId, reportId)
           VALUES (UUID(), CURRENT_TIMESTAMP, 'UNREAD', 'REPORT', ?, ?)`,
          [contentOwnerId, reportId],
        )
      }
      return { id: reportId, status: 'RESOLVED', deleteContent: options.deleteContent }
    })
  }

  async getAnalytics(range: AnalyticsRange) {
    const { from, to } = range
    const query = (sql: string, params: unknown[] = []) => this.dataSource.query(sql, params)
    const [totals] = await query(
      `SELECT
        (SELECT COUNT(*) FROM registeredUsers) AS totalUsers,
        (SELECT COUNT(*) FROM registeredUsers WHERE status = 'ACTIVE') AS activeUsers,
        (SELECT COUNT(*) FROM movies) AS totalMovies,
        (SELECT COUNT(*) FROM blogs) AS totalBlogs,
        (SELECT COUNT(*) FROM comments) AS totalComments,
        (SELECT COUNT(*) FROM reports) AS totalReports`,
    )
    const [period] = await query(
      `SELECT
        (SELECT COUNT(*) FROM blogs WHERE dateCreated >= ? AND dateCreated < DATE_ADD(?, INTERVAL 1 DAY)) AS blogsCreated,
        (SELECT COUNT(*) FROM comments WHERE date >= ? AND date < DATE_ADD(?, INTERVAL 1 DAY)) AS commentsCreated,
        (SELECT COUNT(*) FROM interaction_logs WHERE createdAt >= ? AND createdAt < DATE_ADD(?, INTERVAL 1 DAY)) AS interactions`,
      [from, to, from, to, from, to],
    )
    const activityTrend = await query(
      `WITH RECURSIVE days AS (
         SELECT CAST(? AS DATE) AS day
         UNION ALL
         SELECT DATE_ADD(day, INTERVAL 1 DAY) FROM days WHERE day < CAST(? AS DATE)
       )
       SELECT days.day AS date,
        COALESCE(blogs.count, 0) AS blogsCreated,
        COALESCE(comments.count, 0) AS commentsCreated,
        COALESCE(interactions.count, 0) AS interactions
       FROM days
       LEFT JOIN (SELECT DATE(dateCreated) day, COUNT(*) count FROM blogs WHERE dateCreated >= ? AND dateCreated < DATE_ADD(?, INTERVAL 1 DAY) GROUP BY DATE(dateCreated)) blogs ON blogs.day = days.day
       LEFT JOIN (SELECT DATE(date) day, COUNT(*) count FROM comments WHERE date >= ? AND date < DATE_ADD(?, INTERVAL 1 DAY) GROUP BY DATE(date)) comments ON comments.day = days.day
       LEFT JOIN (SELECT DATE(createdAt) day, COUNT(*) count FROM interaction_logs WHERE createdAt >= ? AND createdAt < DATE_ADD(?, INTERVAL 1 DAY) GROUP BY DATE(createdAt)) interactions ON interactions.day = days.day
       ORDER BY days.day`,
      [from, to, from, to, from, to, from, to],
    )
    const interactions = await query(
      `SELECT action, COUNT(*) AS count FROM interaction_logs
       WHERE createdAt >= ? AND createdAt < DATE_ADD(?, INTERVAL 1 DAY)
       GROUP BY action ORDER BY count DESC`,
      [from, to],
    )
    const moderation = await query(
      `SELECT moderationStatus AS status, COUNT(*) AS count FROM blogs
       GROUP BY moderationStatus ORDER BY count DESC`,
    )
    const reportStatuses = await query(
      `SELECT status, COUNT(*) AS count FROM reports GROUP BY status ORDER BY count DESC`,
    )
    const topGenres = await query(
      `SELECT g.id, g.name, COUNT(DISTINCT il.id) AS interactionCount
       FROM interaction_logs il
       INNER JOIN movies m ON il.targetType = 'MOVIE' AND il.targetId = m.id
       INNER JOIN movies_genres mg ON mg.movieId = m.id
       INNER JOIN genres g ON g.id = mg.genreId
       WHERE il.createdAt >= ? AND il.createdAt < DATE_ADD(?, INTERVAL 1 DAY)
       GROUP BY g.id, g.name ORDER BY interactionCount DESC LIMIT 10`,
      [from, to],
    )
    const trendingMovies = await query(
      `SELECT m.id, m.title, m.posterSource, COUNT(il.id) AS score
       FROM interaction_logs il INNER JOIN movies m ON il.targetId = m.id
       WHERE il.targetType = 'MOVIE' AND il.createdAt >= ? AND il.createdAt < DATE_ADD(?, INTERVAL 1 DAY)
       GROUP BY m.id, m.title, m.posterSource ORDER BY score DESC LIMIT 10`,
      [from, to],
    )
    const trendingBlogs = await query(
      `SELECT b.id, LEFT(b.content, 180) AS content, COUNT(il.id) AS score
       FROM interaction_logs il INNER JOIN blogs b ON il.targetId = b.id
       WHERE il.targetType = 'BLOG' AND b.status = 'PUBLISHED' AND il.createdAt >= ? AND il.createdAt < DATE_ADD(?, INTERVAL 1 DAY)
       GROUP BY b.id, b.content ORDER BY score DESC LIMIT 10`,
      [from, to],
    )
    const trendingTopics = await query(
      `SELECT t.id, t.name, COUNT(il.id) AS interactionCount, COUNT(DISTINCT b.id) AS blogCount
       FROM interaction_logs il
       INNER JOIN blogs b ON il.targetType = 'BLOG' AND il.targetId = b.id AND b.status = 'PUBLISHED'
       INNER JOIN blogs_tags bt ON bt.blogId = b.id
       INNER JOIN tags t ON t.id = bt.tagId
       WHERE il.createdAt >= ? AND il.createdAt < DATE_ADD(?, INTERVAL 1 DAY)
       GROUP BY t.id, t.name ORDER BY interactionCount DESC, blogCount DESC LIMIT 10`,
      [from, to],
    )

    return {
      range,
      totals,
      period,
      activityTrend,
      interactions,
      moderation,
      reportStatuses,
      topGenres,
      trendingMovies,
      trendingBlogs,
      trendingTopics,
      reportsInRange: null,
      reportsInRangeUnavailableReason: 'reports does not currently store a submission timestamp.',
      userGrowth: null,
      userGrowthUnavailableReason: 'registeredUsers does not currently store account creation time.',
    }
  }
}
