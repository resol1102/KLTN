import { Request, Response } from 'express'
import { AdminService } from '~/services/admin.service'

export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  async getUsers(req: Request, res: Response): Promise<void> {
    try {
      const users = await this.adminService.listUsers({
        query: typeof req.query.q === 'string' ? req.query.q : '',
        role: typeof req.query.role === 'string' ? req.query.role : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      })
      res.status(200).json({ data: users })
    } catch (error) {
      res.status(500).json({ message: (error as Error).message })
    }
  }

  async setUserStatus(req: Request, res: Response): Promise<void> {
    try {
      const { status } = req.body as { status?: string }
      if (status !== 'ACTIVE' && status !== 'DEACTIVATED') {
        res.status(400).json({ message: 'Status must be ACTIVE or DEACTIVATED' })
        return
      }
      const user = await this.adminService.setUserStatus(req.params.userId, status, res.locals.user.id)
      res.status(200).json({ data: user })
    } catch (error) {
      const message = (error as Error).message
      res.status(message === 'User not found' ? 404 : 400).json({ message })
    }
  }

  async getModerationQueue(req: Request, res: Response): Promise<void> {
    try {
      const requestedStatus = typeof req.query.status === 'string' ? req.query.status : undefined
      if (requestedStatus && !['ALL', 'PENDING', 'NEEDS_REVIEW', 'APPROVED', 'VIOLATED', 'REVIEW_FAILED'].includes(requestedStatus)) {
        res.status(400).json({ message: 'Status must be ALL, PENDING, NEEDS_REVIEW, APPROVED, VIOLATED, or REVIEW_FAILED' })
        return
      }
      const blogs = await this.adminService.getModerationQueue(
        typeof req.query.q === 'string' ? req.query.q : '',
        requestedStatus as 'ALL' | 'PENDING' | 'NEEDS_REVIEW' | 'APPROVED' | 'VIOLATED' | 'REVIEW_FAILED' | undefined,
      )
      res.status(200).json({ data: blogs })
    } catch (error) {
      res.status(500).json({ message: (error as Error).message })
    }
  }

  async getReports(req: Request, res: Response): Promise<void> {
    try {
      const reports = await this.adminService.listReports({
        query: typeof req.query.q === 'string' ? req.query.q : '',
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        type: typeof req.query.type === 'string' ? req.query.type : undefined,
      })
      res.status(200).json({ data: reports })
    } catch (error) {
      res.status(500).json({ message: (error as Error).message })
    }
  }

  async deleteReports(req: Request, res: Response): Promise<void> {
    try {
      const { reportIds } = req.body as { reportIds?: unknown }
      if (!Array.isArray(reportIds) || reportIds.some((id) => typeof id !== 'string')) {
        res.status(400).json({ message: 'reportIds must be an array of report IDs' })
        return
      }
      res.status(200).json({ data: await this.adminService.deleteReports(reportIds) })
    } catch (error) {
      res.status(400).json({ message: (error as Error).message })
    }
  }

  async resolveReport(req: Request, res: Response): Promise<void> {
    try {
      const { deleteContent = false, reason } = req.body as { deleteContent?: boolean; reason?: string }
      if (typeof deleteContent !== 'boolean') {
        res.status(400).json({ message: 'deleteContent must be a boolean' })
        return
      }
      const result = await this.adminService.resolveReport(req.params.reportId, res.locals.user.id, {
        deleteContent,
        reason,
      })
      res.status(200).json({ data: result })
    } catch (error) {
      const message = (error as Error).message
      res.status(message === 'Report not found' ? 404 : 400).json({ message })
    }
  }

  async decideModeration(req: Request, res: Response): Promise<void> {
    try {
      const { decision, reason } = req.body as { decision?: string; reason?: string }
      if (decision !== 'APPROVE' && decision !== 'REJECT') {
        res.status(400).json({ message: 'Decision must be APPROVE or REJECT' })
        return
      }
      if (decision === 'REJECT' && !reason?.trim()) {
        res.status(400).json({ message: 'A reason is required to reject a blog' })
        return
      }
      const result = await this.adminService.decideModeration(
        req.params.blogId,
        res.locals.user.id,
        decision,
        reason,
      )
      res.status(200).json({ data: result.blog })
    } catch (error) {
      const message = (error as Error).message
      res.status(message === 'Blog not found' ? 404 : 400).json({ message })
    }
  }

  async getAnalytics(req: Request, res: Response): Promise<void> {
    try {
      const now = new Date()
      const defaultTo = now.toISOString().slice(0, 10)
      const defaultFrom = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      const from = typeof req.query.from === 'string' ? req.query.from : defaultFrom
      const to = typeof req.query.to === 'string' ? req.query.to : defaultTo
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
        res.status(400).json({ message: 'from and to must be valid YYYY-MM-DD dates, with from <= to' })
        return
      }
      res.status(200).json({ data: await this.adminService.getAnalytics({ from, to }) })
    } catch (error) {
      res.status(500).json({ message: (error as Error).message })
    }
  }
}
