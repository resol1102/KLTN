import { Router } from 'express'
import { AdminController } from '~/controllers/admin.controller'
import { AppDataSource } from '~/data-source'
import { authenticateToken, isAdmin } from '~/middlewares/auth.middleware'
import { AdminService } from '~/services/admin.service'
import { AdminChatController } from '~/controllers/adminChat.controller'
import { AdminChatService } from '~/services/adminChat.service'
import { adminChatRateLimit } from '~/middlewares/adminChatRateLimit.middleware'

const adminRouter = Router()
const adminController = new AdminController(new AdminService(AppDataSource))
const adminChatController = new AdminChatController(new AdminChatService(AppDataSource))

adminRouter.use(authenticateToken, isAdmin)
adminRouter.get('/users', (req, res) => adminController.getUsers(req, res))
adminRouter.patch('/users/:userId/status', (req, res) => adminController.setUserStatus(req, res))
adminRouter.get('/moderation', (req, res) => adminController.getModerationQueue(req, res))
adminRouter.patch('/moderation/:blogId', (req, res) => adminController.decideModeration(req, res))
adminRouter.get('/reports', (req, res) => adminController.getReports(req, res))
adminRouter.delete('/reports', (req, res) => adminController.deleteReports(req, res))
adminRouter.patch('/reports/:reportId/resolve', (req, res) => adminController.resolveReport(req, res))
adminRouter.get('/analytics', (req, res) => adminController.getAnalytics(req, res))
adminRouter.get('/chat/sessions', (req, res) => adminChatController.listSessions(req, res))
adminRouter.delete('/chat/sessions/:sessionId', (req, res) => adminChatController.deleteSession(req, res))
adminRouter.get('/chat/sessions/:sessionId', (req, res) => adminChatController.getSession(req, res))
adminRouter.post('/chat/messages', adminChatRateLimit, (req, res) => adminChatController.sendMessage(req, res))
adminRouter.post('/chat/confirm', (req, res) => adminChatController.confirm(req, res))

export default adminRouter
