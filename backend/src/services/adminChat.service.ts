import { DataSource, EntityManager, In } from 'typeorm'
import { AdminActionLog } from '~/models/adminActionLog.model'
import { AdminChatConfirmation, AdminConfirmedAction } from '~/models/adminChatConfirmation.model'
import { Blog } from '~/models/blog.model'
import { ChatSession } from '~/models/chatSession.model'
import { RegisteredUser } from '~/models/registeredUser.model'
import { AdminService } from '~/services/admin.service'

const MAX_INPUT = 1200
const MAX_HISTORY = 6
const MAX_BATCH = 20
const CONFIRMATION_TTL_MS = 5 * 60_000

type AdminIntent =
  | 'SQL_QUERY'
  | 'ANALYTICS'
  | 'FIND_REPORTS'
  | 'LIST_VIOLATED_BLOGS'
  | 'RESOLVE_REPORTS'
  | 'DELETE_FLAGGED_BLOGS'
  | 'CHAT'
type AdminPlan = {
  intent: AdminIntent
  reply: string
  metric: string
  from?: string
  to?: string
  query?: string
  content?: string
  status?: string
  type?: string
  deleteContent?: boolean
  reason?: string
  sql?: string
}
type PreviewItem = { id: string; label: string; detail: string }
type AdminChatTurn = { role: 'user' | 'assistant'; content: string; time: string }

export class AdminChatProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'AdminChatProviderError'
  }
}

export class AdminChatService {
  private readonly adminService: AdminService

  constructor(private readonly dataSource: DataSource) {
    this.adminService = new AdminService(dataSource)
  }

  async listSessions(adminId: string) {
    const sessions = await this.dataSource.getRepository(ChatSession).find({
      where: { owner: { id: adminId } as unknown as RegisteredUser, type: 'ADMIN' },
      take: 20,
    })
    return sessions.map((session) => ({
      id: session.id,
      title: session.messages?.find((item) => item.role === 'user')?.content.slice(0, 72) || 'Admin chat',
      messageCount: session.messages?.length ?? 0,
    }))
  }

  async getSession(adminId: string, sessionId: string) {
    const session = await this.dataSource.getRepository(ChatSession).findOne({
      where: { id: sessionId, owner: { id: adminId } as unknown as RegisteredUser, type: 'ADMIN' },
    })
    if (!session) throw new Error('Chat session not found')
    return { id: session.id, messages: session.messages ?? [] }
  }

  async deleteSession(adminId: string, sessionId: string) {
    const repository = this.dataSource.getRepository(ChatSession)
    const session = await repository.findOne({
      where: { id: sessionId, owner: { id: adminId } as unknown as RegisteredUser, type: 'ADMIN' },
    })
    if (!session) throw new Error('Chat session not found')
    await repository.remove(session)
    return { id: sessionId, deleted: true }
  }

  async sendMessage(adminId: string, input: { sessionId?: string; message: string; history?: AdminChatTurn[] }) {
    const message = input.message.trim()
    if (!message) throw new Error('Message is required')
    if (message.length > MAX_INPUT) throw new Error(`Message must be ${MAX_INPUT} characters or fewer`)

    const sessions = this.dataSource.getRepository(ChatSession)
    let session: ChatSession | null = null
    if (input.sessionId) {
      session = await sessions.findOne({
        where: { id: input.sessionId, owner: { id: adminId } as unknown as RegisteredUser, type: 'ADMIN' },
      })
      if (!session) throw new Error('Chat session not found')
    } else {
      const owner = await this.dataSource.getRepository(RegisteredUser).findOne({
        where: { id: adminId } as never,
        select: ['id', 'role'] as never,
      })
      if (!owner || owner.getRole() !== 'ADMIN') throw new Error('Admin not found')
      session = sessions.create({ owner, type: 'ADMIN', messages: [] })
    }

    const previous: AdminChatTurn[] = session.messages ?? input.history ?? []
    const context = previous
      .slice(-MAX_HISTORY)
      .map((item) => ({ role: item.role, content: item.content.slice(0, 500) }))
    const deletionRequested = this.explicitlyRequestsDeletion(message)
    const exactContent = this.extractExactBlogContent(message)
    let plan: AdminPlan
    if (this.readViolatedBlogsRequest(message, previous)) {
      plan = {
        intent: 'LIST_VIOLATED_BLOGS',
        reply: '',
        metric: 'VIOLATED_BLOGS',
      }
    } else if (this.readFindReportsRequest(message, previous)) {
      plan = {
        intent: 'FIND_REPORTS',
        reply: '',
        metric: 'TOTAL_REPORTS',
        status: 'PENDING',
      }
    } else {
      plan = await this.interpret(message, context)
    }

    if (deletionRequested && exactContent && /(blog|bai viet)/.test(this.normalizeVietnamese(message))) {
      plan.intent = 'DELETE_FLAGGED_BLOGS'
      plan.content = exactContent
    }
    if (plan.intent === 'DELETE_FLAGGED_BLOGS' && !this.explicitlyRequestsDeletion(message)) {
      plan.intent = 'CHAT'
      plan.reply =
        'Tôi chưa thấy yêu cầu xóa rõ ràng. Nếu bạn muốn xem blog vi phạm, hãy yêu cầu liệt kê; nếu muốn xóa, hãy nói rõ “xóa blog vi phạm”.'
    }
    const result = await this.executeReadOrPreview(adminId, plan)
    const now = new Date().toISOString()
    const turns = (
      [
        ...previous,
        { role: 'user' as const, content: message, time: now },
        { role: 'assistant' as const, content: result.reply, time: new Date().toISOString() },
      ] satisfies AdminChatTurn[]
    ).slice(-60)
    session.messages = turns
    const saved = await sessions.save(session)
    return { sessionId: saved.id, ...result, messages: turns }
  }

  async confirm(adminId: string, confirmationId: string) {
    return this.dataSource.transaction(async (manager) => {
      const confirmations = manager.getRepository(AdminChatConfirmation)
      const confirmation = await confirmations
        .createQueryBuilder('confirmation')
        .innerJoin('confirmation.requestedBy', 'requester')
        .where('confirmation.id = :confirmationId', { confirmationId })
        .andWhere('requester.id = :adminId', { adminId })
        .setLock('pessimistic_write')
        .getOne()
      if (!confirmation) throw new Error('Confirmation not found or does not belong to this admin')
      if (confirmation.confirmedAt) throw new Error('This confirmation was already used')
      if (confirmation.expiresAt.getTime() < Date.now())
        throw new Error('Confirmation expired. Run the request again to get a fresh preview')

      const action = confirmation.action
      let affectedIds: string[]
      let actionName: string
      if (action.kind === 'RESOLVE_REPORTS') {
        affectedIds = await this.resolveReports(manager, adminId, action)
        actionName = action.deleteContent ? 'CHAT_RESOLVE_REPORTS_AND_HIDE_CONTENT' : 'CHAT_RESOLVE_REPORTS'
      } else {
        affectedIds = await this.deleteFlaggedBlogs(manager, action.blogIds)
        actionName = 'CHAT_DELETE_FLAGGED_BLOGS'
      }

      await manager.getRepository(AdminActionLog).save(
        manager.getRepository(AdminActionLog).create({
          admin: { id: adminId } as unknown as RegisteredUser,
          action: actionName,
          affectedItems: affectedIds,
        }),
      )
      confirmation.confirmedAt = new Date()
      await confirmations.save(confirmation)
      return { action: actionName, affectedCount: affectedIds.length, affectedIds }
    })
  }

  private async resolveReports(
    manager: EntityManager,
    adminId: string,
    action: Extract<AdminConfirmedAction, { kind: 'RESOLVE_REPORTS' }>,
  ): Promise<string[]> {
    const ids = [...new Set(action.reportIds)]
    if (!ids.length || ids.length > MAX_BATCH) throw new Error('Invalid report batch')
    const placeholders = ids.map(() => '?').join(',')
    const rows = (await manager.query(
      `SELECT id, blogId, commentId FROM reports WHERE id IN (${placeholders}) AND status = 'PENDING' FOR UPDATE`,
      ids,
    )) as Array<{ id: string; blogId: string | null; commentId: string | null }>
    if (rows.length !== ids.length)
      throw new Error('Some reports are no longer pending. Refresh the queue and request a new preview')
    if (action.deleteContent) {
      if (!action.reason?.trim()) throw new Error('A reason is required when removing reported content')
      const blogIds = [...new Set(rows.flatMap((row) => (row.blogId ? [row.blogId] : [])))]
      const commentIds = [...new Set(rows.flatMap((row) => (row.commentId ? [row.commentId] : [])))]
      if (blogIds.length)
        await manager.query(
          `UPDATE blogs SET status = 'DELETED' WHERE id IN (${blogIds.map(() => '?').join(',')})`,
          blogIds,
        )
      if (commentIds.length)
        await manager.query(
          `UPDATE comments SET status = 'DELETED' WHERE id IN (${commentIds.map(() => '?').join(',')})`,
          commentIds,
        )
    }
    await manager.query(
      `UPDATE reports SET status = 'RESOLVED', handledById = ?, handledDate = CURRENT_TIMESTAMP, deletionReason = ? WHERE id IN (${placeholders})`,
      [adminId, action.deleteContent ? action.reason!.trim() : null, ...ids],
    )
    return ids
  }

  private async deleteFlaggedBlogs(manager: EntityManager, blogIds: string[]): Promise<string[]> {
    const ids = [...new Set(blogIds)]
    if (!ids.length || ids.length > MAX_BATCH) throw new Error('Invalid blog batch')
    const rows = (await manager.query(
      `SELECT id FROM blogs WHERE id IN (${ids.map(() => '?').join(',')}) AND moderationStatus = 'VIOLATED' AND status IN ('HIDDEN', 'DELETED') FOR UPDATE`,
      ids,
    )) as Array<{ id: string }>
    if (rows.length !== ids.length)
      throw new Error('Some flagged blogs changed since the preview. Request a fresh preview')
    await manager.getRepository(Blog).delete({ id: In(ids) })
    return ids
  }

  private async executeReadOrPreview(adminId: string, plan: AdminPlan) {
    switch (plan.intent) {
      case 'SQL_QUERY':
        return { ...(await this.executeReadOnlySql(plan.sql ?? '')), confirmation: null }
      case 'ANALYTICS':
        return { ...(await this.answerAnalytics(plan)), confirmation: null }
      case 'FIND_REPORTS':
        return { ...(await this.searchReports(plan)), confirmation: null }
      case 'LIST_VIOLATED_BLOGS':
        return { ...(await this.listViolatedBlogs()), confirmation: null }
      case 'RESOLVE_REPORTS':
        return this.previewReportResolution(adminId, plan)
      case 'DELETE_FLAGGED_BLOGS':
        return this.previewBlogDeletion(adminId, plan)
      default:
        return {
          reply:
            plan.reply ||
            'Tôi có thể truy vấn dữ liệu hệ thống bằng câu hỏi tự nhiên, hoặc tạo preview xử lý report/blog để bạn xác nhận.',
          preview: [],
          confirmation: null,
        }
    }
  }

  private async getQueryableSchema() {
    const rows = await this.dataSource.query(
      `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName, DATA_TYPE AS dataType
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
       ORDER BY TABLE_NAME, ORDINAL_POSITION`,
    ) as Array<{ tableName: string; columnName: string; dataType: string }>
    const excludedTables = new Set(['verificationCodes', 'chatSessions', 'admin_chat_confirmations', 'admin_action_logs'])
    const excludedColumn = /(password|refresh.?token|secret|api.?key|otp|verification.?code)/i
    const tables = new Map<string, string[]>()
    for (const row of rows) {
      if (excludedTables.has(row.tableName) || excludedColumn.test(row.columnName)) continue
      const columns = tables.get(row.tableName) ?? []
      columns.push(`${row.columnName} ${row.dataType}`)
      tables.set(row.tableName, columns)
    }
    return [...tables.entries()].map(([name, columns]) => `${name}(${columns.join(', ')})`).join('\n')
  }

  private async executeReadOnlySql(source: string) {
    const sql = source.trim().replace(/;$/, '')
    if (!/^SELECT\b/i.test(sql) || /;|--|\/\*|\*\/|#/.test(sql))
      throw new Error('AI generated an invalid query. Please rephrase the question.')
    if (/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|GRANT|REVOKE|CALL|DO|HANDLER|LOAD|OUTFILE|DUMPFILE|INTO|FOR\s+UPDATE|LOCK\s+IN\s+SHARE|SLEEP|BENCHMARK|LOAD_FILE|GET_LOCK|RELEASE_LOCK)\b/i.test(sql) || /@/.test(sql))
      throw new Error('Only read-only SELECT queries are allowed.')
    if (/\b(password|refresh.?token|secret|api.?key|otp|verification.?code)\b/i.test(sql))
      throw new Error('The query requests a restricted field.')
    const schema = await this.getQueryableSchema()
    const knownTables = new Set(schema.split('\n').map((table) => table.slice(0, table.indexOf('(')).toLowerCase()))
    const referencedTables = [...sql.matchAll(/\b(?:FROM|JOIN)\s+`?([a-zA-Z_][\w$]*)`?/gi)].map((match) => match[1].toLowerCase())
    if (!referencedTables.length || referencedTables.some((table) => !knownTables.has(table)))
      throw new Error('The query references a table outside the available database schema.')
    const limitMatches = [...sql.matchAll(/\bLIMIT\s+(\d+)(?:\s*,\s*(\d+))?/gi)]
    if (limitMatches.length > 1) throw new Error('The query may contain only one LIMIT clause.')
    if (limitMatches.length && Number(limitMatches[0][2] ?? limitMatches[0][1]) > 50)
      throw new Error('The query result limit cannot exceed 50 rows.')
    const boundedSql = limitMatches.length ? sql : `${sql} LIMIT 50`
    const runner = this.dataSource.createQueryRunner()
    try {
      await runner.connect()
      await runner.query('SET TRANSACTION READ ONLY')
      await runner.startTransaction()
      const rows = await runner.query(boundedSql) as Array<Record<string, unknown>>
      await runner.commitTransaction()
      const summary = rows.length === 1
        ? Object.entries(rows[0]).slice(0, 8).map(([key, value]) => `${key}: ${String(value ?? '').slice(0, 180)}`).join(' · ')
        : ''
      const preview = rows.slice(0, 50).map((row, index) => {
        const entries = Object.entries(row)
        const label = entries.slice(0, 2).map(([key, value]) => `${key}: ${String(value ?? '')}`).join(' · ') || `Kết quả ${index + 1}`
        const detail = entries.slice(2).map(([key, value]) => `${key}: ${String(value ?? '')}`).join(' · ')
        return { id: String(row.id ?? row[Object.keys(row)[0]] ?? index), label: label.slice(0, 180), detail: detail.slice(0, 400) }
      })
      return {
        reply: rows.length ? (summary ? `${summary}.` : `Tìm thấy ${rows.length} kết quả phù hợp.`) : 'Không tìm thấy dữ liệu phù hợp với câu hỏi.',
        preview,
      }
    } catch (error) {
      if (runner.isTransactionActive) await runner.rollbackTransaction()
      throw error
    } finally {
      await runner.release()
    }
  }

  private normalizeVietnamese(value: string) {
    return value
      .toLocaleLowerCase('vi')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
  }

  private readViolatedBlogsRequest(message: string, history: Array<Pick<AdminChatTurn, 'role' | 'content'>>) {
    if (this.explicitlyRequestsDeletion(message)) return false
    const current = this.normalizeVietnamese(message)
    const context = this.normalizeVietnamese([...history.map((turn) => turn.content), message].join(' '))

    const asksAboutBlogs = /\b(blog|bai viet|bai dang|post)\b/.test(current)
    const asksAboutViolations = /\b(vi pham|violate|violat|flagged|moderation|can duyet|can xu ly)\b/.test(current)
    if (asksAboutBlogs && asksAboutViolations && !/\b(bao nhieu|so luong|dem|tong so)\b/.test(current)) {
      return true
    }

    const asksToShow =
      /\b(show|list|display|hien thi|liet ke|cho xem|xem|bai viet nao|bai nao|cac bai viet|danh sach|nhung bai)\b/.test(
        current,
      ) || /\b(la cac bai viet nao|la nhung bai nao|show .* bai|show .* bai viet|liet ke .* bai)\b/.test(current)
    const topicIsViolatedBlogs = /(blog|bai viet)/.test(context) && /(vi pham|violat|flagged|moderation)/.test(context)
    return asksToShow && topicIsViolatedBlogs
  }

  private readFindReportsRequest(message: string, history: Array<Pick<AdminChatTurn, 'role' | 'content'>>) {
    if (
      this.explicitlyRequestsDeletion(message) ||
      /\b(resolve|xu ly|giai quyet)\b/.test(this.normalizeVietnamese(message))
    ) {
      return false
    }
    const current = this.normalizeVietnamese(message)
    const mentionsReport = /\b(report|bao cao|to cao)\b/.test(current)
    const asksToShow =
      /\b(show|list|display|hien thi|liet ke|cho xem|xem|danh sach|cac report|cac bao cao)\b/.test(current)
    if (
      mentionsReport &&
      (asksToShow || /\b(cho|pending|chua xu ly)\b/.test(current)) &&
      !/\b(bao nhieu|so luong|dem|tong so)\b/.test(current)
    ) {
      return true
    }
    return false
  }

  private explicitlyRequestsDeletion(message: string) {
    return /\b(xoa|delete|remove|permanently delete|hard delete|go bo vinh vien)\b/.test(
      this.normalizeVietnamese(message),
    )
  }

  private extractExactBlogContent(message: string) {
    const match = message.match(/(?:content|nội dung)\s*(?:là|=|bằng|is|equals)\s*["'“”‘’](.+?)["'“”‘’]/i)
    return match?.[1]?.trim().slice(0, 500)
  }

  private async answerAnalytics(plan: AdminPlan) {
    const range = this.validRange(plan.from, plan.to)
    const data = await this.adminService.getAnalytics(range)
    const metrics: Record<string, [string, unknown]> = {
      TOTAL_USERS: ['Tổng số người dùng', data.totals.totalUsers],
      ACTIVE_USERS: ['Người dùng đang hoạt động', data.totals.activeUsers],
      TOTAL_MOVIES: ['Tổng số phim', data.totals.totalMovies],
      TOTAL_BLOGS: ['Tổng số blog', data.totals.totalBlogs],
      TOTAL_COMMENTS: ['Tổng số bình luận', data.totals.totalComments],
      TOTAL_REPORTS: ['Tổng số report', data.totals.totalReports],
      PENDING_REPORTS: [
        'Report đang chờ xử lý',
        data.reportStatuses.find((item: { status: string }) => item.status === 'PENDING')?.count ?? 0,
      ],
      VIOLATED_BLOGS: [
        'Blog bị đánh dấu vi phạm',
        data.moderation.find((item: { status: string }) => item.status === 'VIOLATED')?.count ?? 0,
      ],
      NEW_BLOGS: ['Blog được tạo trong khoảng thời gian', data.period.blogsCreated],
      NEW_COMMENTS: ['Bình luận trong khoảng thời gian', data.period.commentsCreated],
      INTERACTIONS: ['Lượt tương tác trong khoảng thời gian', data.period.interactions],
    }
    if (plan.metric === 'TOPICS') {
      const topics = (data.trendingTopics as Array<{ name: string; interactionCount: number; blogCount: number }>).slice(0, 10)
      return {
        reply: topics.length
          ? `Các topic trending từ ${range.from} đến ${range.to}: ${topics.map((topic, index) => `${index + 1}. ${topic.name} (${Number(topic.interactionCount).toLocaleString('vi-VN')} tương tác, ${Number(topic.blogCount).toLocaleString('vi-VN')} bài viết)`).join('; ')}.`
          : `Chưa có tương tác với topic blog trong khoảng ${range.from} đến ${range.to}.`,
        preview: [],
      }
    }
    if (plan.metric === 'SYSTEM_SUMMARY') {
      return {
        reply: [
          `Tổng quan hệ thống (${range.from} đến ${range.to}):`,
          `Người dùng: ${Number(data.totals.totalUsers).toLocaleString('vi-VN')} tổng, ${Number(data.totals.activeUsers).toLocaleString('vi-VN')} hoạt động.`,
          `Phim: ${Number(data.totals.totalMovies).toLocaleString('vi-VN')}; blog: ${Number(data.totals.totalBlogs).toLocaleString('vi-VN')} (${Number(data.period.blogsCreated).toLocaleString('vi-VN')} bài mới); bình luận: ${Number(data.totals.totalComments).toLocaleString('vi-VN')} (${Number(data.period.commentsCreated).toLocaleString('vi-VN')} mới).`,
          `Report: ${Number(data.totals.totalReports).toLocaleString('vi-VN')} tổng, ${Number(data.reportStatuses.find((item: { status: string }) => item.status === 'PENDING')?.count ?? 0).toLocaleString('vi-VN')} đang chờ; blog vi phạm: ${Number(data.moderation.find((item: { status: string }) => item.status === 'VIOLATED')?.count ?? 0).toLocaleString('vi-VN')}.`,
          `Lượt tương tác trong kỳ: ${Number(data.period.interactions).toLocaleString('vi-VN')}.`,
        ].join(' '),
        preview: [],
      }
    }
    const metric = metrics[plan.metric] ?? metrics.TOTAL_USERS
    return {
      reply: `${metric[0]}: ${Number(metric[1] ?? 0).toLocaleString('vi-VN')} (${range.from} đến ${range.to}).`,
      preview: [],
    }
  }

  private async searchReports(plan: AdminPlan) {
    const reports = (await this.adminService.listReports({
      query: plan.query,
      status: plan.status || 'PENDING',
      type: plan.type,
    })) as Array<Record<string, unknown>>
    const preview = reports.slice(0, MAX_BATCH).map((row) => ({
      id: String(row.id),
      label: `${String(row.type)} · ${String(row.reason)}`,
      detail: `${String(row.reporterName ?? 'Unknown reporter')} reported ${String(row.contentOwnerName ?? 'unknown user')}: ${String(row.blogContent ?? row.commentContent ?? row.parentBlogContent ?? row.movieTitle ?? '').slice(0, 180)}`,
    }))
    return { reply: `Tìm thấy ${reports.length} report phù hợp. Hiển thị tối đa ${MAX_BATCH} kết quả.`, preview }
  }

  private async listViolatedBlogs() {
    const blogs = await this.adminService.listViolatedBlogsForChat(MAX_BATCH)
    const preview = blogs.map((blog) => ({
      id: blog.id,
      label: `Bài viết vi phạm${blog.moderationLabel ? ` · ${blog.moderationLabel}` : ''}`,
      detail: [
        `Tác giả: ${blog.authorName ?? 'Không rõ'}`,
        `Trạng thái: ${blog.status}`,
        blog.moderatorName ? `Xử lý bởi: ${blog.moderatorName}` : undefined,
        blog.moderationReason ? `Lý do: ${blog.moderationReason}` : undefined,
        `Ngày đăng: ${new Date(blog.dateCreated).toLocaleDateString('vi-VN')}`,
        `Nội dung: ${blog.content.slice(0, 240)}${blog.content.length > 240 ? '…' : ''}`,
      ]
        .filter(Boolean)
        .join(' · '),
    }))
    return {
      reply: blogs.length
        ? `Có ${blogs.length} bài viết được đánh dấu vi phạm. Danh sách hiển thị bên dưới.`
        : 'Hiện không có bài viết nào được đánh dấu vi phạm.',
      preview,
    }
  }

  private async previewReportResolution(adminId: string, plan: AdminPlan) {
    if (plan.deleteContent && !plan.reason?.trim()) {
      return {
        reply:
          'Bạn muốn gỡ nội dung khi resolve report. Hãy cung cấp lý do gỡ nội dung trước; chatbot sẽ tạo preview mới rồi chờ bạn xác nhận.',
        preview: [],
        confirmation: null,
      }
    }
    const reports = (await this.adminService.listReports({
      query: plan.query,
      status: 'PENDING',
      type: plan.type,
    })) as Array<Record<string, unknown>>
    const selected = reports.slice(0, MAX_BATCH)
    if (!selected.length) return { reply: 'Không tìm thấy report phù hợp để xử lý.', preview: [], confirmation: null }
    const preview = selected.map((row) => ({
      id: String(row.id),
      label: `${String(row.type)} · ${String(row.reason)}`,
      detail: `${String(row.reporterName ?? 'Unknown reporter')} reported ${String(row.contentOwnerName ?? 'unknown user')}: ${String(row.blogContent ?? row.commentContent ?? '').slice(0, 140)}`,
    }))
    const action: AdminConfirmedAction = {
      kind: 'RESOLVE_REPORTS',
      reportIds: selected.map((row) => String(row.id)),
      deleteContent: plan.deleteContent === true,
      reason: plan.reason,
    }
    const confirmation = await this.createConfirmation(adminId, action, preview)
    const verb = action.deleteContent ? 'đánh dấu nội dung là DELETED và resolve' : 'resolve'
    return {
      reply: `Preview: sẽ ${verb} ${preview.length} report. Xác nhận nếu bạn muốn thực hiện. Confirmation hết hạn sau 5 phút.`,
      preview,
      confirmation,
    }
  }

  private async previewBlogDeletion(adminId: string, plan: AdminPlan) {
    const selected = await this.adminService.findFlaggedBlogsForChat({
      exactContent: plan.content,
      query: plan.content ? undefined : plan.query,
      limit: MAX_BATCH,
    })
    if (!selected.length)
      return {
        reply: plan.content
          ? `Không tìm thấy blog VIOLATED có nội dung chính xác là “${plan.content}” đủ điều kiện xóa.`
          : 'Không có blog VIOLATED đang ẩn/xóa để dọn dẹp.',
        preview: [],
        confirmation: null,
      }
    const preview = selected.map((blog) => ({
      id: blog.id,
      label: `Blog vi phạm · ${blog.moderationLabel ?? 'VIOLATED'}`,
      detail: `${blog.moderationReason ?? 'Không có lý do'} — ${blog.content.slice(0, 140)}`,
    }))
    const confirmation = await this.createConfirmation(
      adminId,
      { kind: 'DELETE_FLAGGED_BLOGS', blogIds: selected.map((blog) => blog.id) },
      preview,
    )
    return {
      reply: `Preview: sẽ xóa vĩnh viễn ${preview.length} blog đã bị đánh dấu VIOLATED. Các comment, report và media liên quan có thể bị xóa theo khóa ngoại. Xác nhận nếu bạn muốn tiếp tục; preview hết hạn sau 5 phút.`,
      preview,
      confirmation,
    }
  }

  private async createConfirmation(adminId: string, action: AdminConfirmedAction, preview: PreviewItem[]) {
    const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS)
    const confirmation = await this.dataSource.getRepository(AdminChatConfirmation).save({
      requestedBy: { id: adminId } as unknown as RegisteredUser,
      action,
      preview,
      expiresAt,
    })
    return { id: confirmation.id, expiresAt, count: preview.length, preview }
  }

  private validRange(from?: string, to?: string) {
    const today = new Date().toISOString().slice(0, 10)
    const defaultFrom = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10)
    const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : defaultFrom
    const end = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : today
    if (start > end) throw new Error('Invalid analytics date range')
    return { from: start, to: end }
  }

  private async interpret(
    message: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
  ): Promise<AdminPlan> {
    const apiKey = process.env.GEMINI_API_KEY
    if (!apiKey) throw new Error('Admin Chatbot is not configured: set GEMINI_API_KEY')
    const model = process.env.GEMINI_ADMIN_CHAT_MODEL || 'gemini-3.1-flash-lite'
    const databaseSchema = await this.getQueryableSchema()
    const instruction = [
      'You are an admin dashboard assistant with NL-to-SQL capability. For any question asking for information, summaries, comparisons, trends, or analysis of system data, generate one accurate SQL_QUERY using only the supplied schema. Do not choose a default table when the request is broad; compose a query across relevant tables or ask a concise clarification if the request is ambiguous.',
      'DATABASE SCHEMA (table names and columns are authoritative; do not invent identifiers):',
      databaseSchema,
      `Current date: ${new Date().toISOString().slice(0, 10)}.`,
      'Generate exactly one read-only SELECT statement. Use joins and aggregation when needed. Include date filters when the admin specifies a period. Alias aggregate columns clearly. Never use writes, multiple statements, comments, restricted credential columns, or tables absent from the schema.',
      'When the user gives a date without a year, interpret it in the current year. For “to now/today”, use the current date as the inclusive end of the requested period.',
      'For SQL_QUERY include the SQL in sql. For CHAT or confirmation-based actions set sql to an empty string.',
      'Return JSON with intent SQL_QUERY and the SQL statement in sql for every data question. For destructive operations choose RESOLVE_REPORTS or DELETE_FLAGGED_BLOGS only when explicitly requested; those still require separate confirmation. Use CHAT only for unrelated conversation.',
      'Never invent query results, schema identifiers, IDs, or actions. The server executes only validated read-only queries or allow-listed confirmation-based actions.',
      'For trending topics, use the tags table joined through blogs_tags to blogs and aggregate interaction_logs in the requested date range. For system summaries, produce one SELECT with clear aggregate aliases relevant to the requested date range.',
      'For destructive or bulk requests, select filters only. The server will show a preview and wait for a separate confirmation.',
      'Report type may be BLOG_REPORT or COMMENT_REPORT. Status values: PENDING or RESOLVED.',
      'Blog status values: PUBLISHED, HIDDEN, DELETED. Blog moderationStatus values: PENDING (awaiting AI), NEEDS_REVIEW (AI unsure, awaiting admin), APPROVED, VIOLATED, REVIEW_FAILED. Violated blogs have moderationStatus = \'VIOLATED\'.',
      'Omit status and type when no specific filter is requested; do not return an empty string for these optional fields.',
      'If the user asks to remove content while resolving reports, set deleteContent true and provide a concise reason if given.',
      'When deleting a violated blog by exact content, put the exact string in the content field and preserve its case and punctuation. Use query for broader text searches. Never drop a requested filter.',
      'Reply in Vietnamese if the admin uses Vietnamese. Keep reply short.',
    ].join('\n')
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    let response: Response | undefined
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: instruction }] },
            contents: [
              ...history.map((item) => ({
                role: item.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: item.content }],
              })),
              { role: 'user', parts: [{ text: message }] },
            ],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 1200,
              responseMimeType: 'application/json',
              responseSchema: {
                type: 'OBJECT',
                properties: {
                  intent: {
                    type: 'STRING',
                    enum: ['SQL_QUERY', 'RESOLVE_REPORTS', 'DELETE_FLAGGED_BLOGS', 'CHAT'],
                  },
                  metric: {
                    type: 'STRING',
                    enum: [
                      'TOTAL_USERS',
                      'ACTIVE_USERS',
                      'TOTAL_MOVIES',
                      'TOTAL_BLOGS',
                      'TOTAL_COMMENTS',
                      'TOTAL_REPORTS',
                      'PENDING_REPORTS',
                      'VIOLATED_BLOGS',
                      'NEW_BLOGS',
                      'NEW_COMMENTS',
                      'INTERACTIONS',
                      'SYSTEM_SUMMARY',
                      'TOPICS',
                    ],
                  },
                  from: { type: 'STRING' },
                  to: { type: 'STRING' },
                  query: { type: 'STRING' },
                  content: { type: 'STRING' },
                  status: { type: 'STRING', enum: ['PENDING', 'RESOLVED'] },
                  type: { type: 'STRING', enum: ['BLOG_REPORT', 'MOVIE_COMMENT', 'BLOG_COMMENT'] },
                  deleteContent: { type: 'BOOLEAN' },
                  reason: { type: 'STRING' },
                  sql: { type: 'STRING' },
                  reply: { type: 'STRING' },
                },
                required: ['intent', 'sql', 'deleteContent', 'reply'],
              },
            },
          }),
          signal: AbortSignal.timeout(20_000),
        })
        if (response.status !== 503 || attempt > 0) break
        await response.body?.cancel()
      } catch (error) {
        if (attempt > 0) {
          console.error('Admin Chatbot could not contact Gemini:', error)
          throw new AdminChatProviderError(503, error instanceof Error ? error.message : 'Network request failed')
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 700))
    }
    if (!response) throw new AdminChatProviderError(503, 'Gemini request failed before receiving a response')
    const payload = (await response.json()) as {
      error?: { message?: string }
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
    }
    if (!response.ok) {
      console.error('Admin Chatbot model request failed:', response.status, payload.error?.message)
      throw new AdminChatProviderError(response.status, payload.error?.message || 'Gemini request failed')
    }
    const text = payload.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? '')
      .join('')
      .trim()
    if (!text) throw new Error('Admin Chatbot received an empty model response')
    const parsed = JSON.parse(text) as Partial<AdminPlan>
    const allowed: AdminIntent[] = [
      'SQL_QUERY',
      'RESOLVE_REPORTS',
      'DELETE_FLAGGED_BLOGS',
      'CHAT',
    ]
    return {
      intent: allowed.includes(parsed.intent as AdminIntent) ? (parsed.intent as AdminIntent) : 'CHAT',
      reply: typeof parsed.reply === 'string' ? parsed.reply.slice(0, 600) : '',
      metric: typeof parsed.metric === 'string' ? parsed.metric : 'TOTAL_USERS',
      from: parsed.from,
      to: parsed.to,
      query: parsed.query?.slice(0, 200),
      content: parsed.content?.slice(0, 500),
      status: ['PENDING', 'RESOLVED'].includes(parsed.status ?? '') ? parsed.status : undefined,
      type: ['BLOG_REPORT', 'MOVIE_COMMENT', 'BLOG_COMMENT'].includes(parsed.type ?? '') ? parsed.type : undefined,
      deleteContent: parsed.deleteContent === true,
      reason: parsed.reason?.slice(0, 500),
      sql: typeof parsed.sql === 'string' ? parsed.sql.slice(0, 10_000) : undefined,
    }
  }
}
