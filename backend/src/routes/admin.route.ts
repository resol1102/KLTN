import { Router } from 'express'
import { AdminController } from '~/controllers/admin.controller'
import { AppDataSource } from '~/data-source'
import { authenticateToken, isAdmin } from '~/middlewares/auth.middleware'
import { AdminService } from '~/services/admin.service'

const adminRouter = Router()
const adminController = new AdminController(new AdminService(AppDataSource))

adminRouter.use(authenticateToken, isAdmin)
adminRouter.get('/users', (req, res) => adminController.getUsers(req, res))
adminRouter.patch('/users/:userId/status', (req, res) => adminController.setUserStatus(req, res))
adminRouter.get('/moderation', (req, res) => adminController.getModerationQueue(req, res))
adminRouter.patch('/moderation/:blogId', (req, res) => adminController.decideModeration(req, res))
adminRouter.get('/reports', (req, res) => adminController.getReports(req, res))
adminRouter.delete('/reports', (req, res) => adminController.deleteReports(req, res))
adminRouter.patch('/reports/:reportId/resolve', (req, res) => adminController.resolveReport(req, res))
adminRouter.get('/analytics', (req, res) => adminController.getAnalytics(req, res))

export default adminRouter
