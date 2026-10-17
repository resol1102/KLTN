import { Request, Response } from 'express'
import { AdminChatProviderError, AdminChatService } from '~/services/adminChat.service'

type AdminChatTurn = { role: 'user' | 'assistant'; content: string; time: string }

export class AdminChatController {
  constructor(private readonly service: AdminChatService) {}

  async listSessions(_req: Request, res: Response): Promise<void> {
    try {
      res.status(200).json({ data: await this.service.listSessions(res.locals.user.id) })
    } catch (error) {
      console.error('Could not list admin chat sessions:', error)
      res.status(500).json({ message: 'Could not load admin chat history' })
    }
  }

  async getSession(req: Request, res: Response): Promise<void> {
    try {
      res.status(200).json({ data: await this.service.getSession(res.locals.user.id, req.params.sessionId) })
    } catch (error) {
      const notFound = (error as Error).message === 'Chat session not found'
      res
        .status(notFound ? 404 : 500)
        .json({ message: notFound ? 'Chat session not found' : 'Could not load chat session' })
    }
  }

  async deleteSession(req: Request, res: Response): Promise<void> {
    try {
      res.status(200).json({ data: await this.service.deleteSession(res.locals.user.id, req.params.sessionId) })
    } catch (error) {
      const notFound = (error as Error).message === 'Chat session not found'
      res.status(notFound ? 404 : 500).json({ message: notFound ? 'Chat session not found' : 'Could not delete chat session' })
    }
  }

  async sendMessage(req: Request, res: Response): Promise<void> {
    const { message, sessionId, history } = req.body as { message?: unknown; sessionId?: unknown; history?: unknown }
    if (typeof message !== 'string' || (sessionId != null && typeof sessionId !== 'string')) {
      res.status(400).json({ message: 'message must be a string and sessionId must be a string' })
      return
    }
    const recentHistory = Array.isArray(history)
      ? history
          .slice(-8)
          .filter(
            (item): item is AdminChatTurn =>
              Boolean(item) &&
              ['user', 'assistant'].includes(item.role) &&
              typeof item.content === 'string' &&
              typeof item.time === 'string',
          )
          .map(({ role, content, time }) => ({ role, content: content.slice(0, 700), time }))
      : undefined
    try {
      const result = await this.service.sendMessage(res.locals.user.id, {
        sessionId: typeof sessionId === 'string' ? sessionId : undefined,
        message,
        history: recentHistory,
      })
      res.status(200).json({ data: result })
    } catch (error) {
      const reason = (error as Error).message
      if (error instanceof AdminChatProviderError) {
        const providerMessage = reason.toLowerCase()
        const message =
          error.status === 401 || error.status === 403
            ? 'Gemini rejected the API key or project permissions. Check GEMINI_API_KEY and Google AI Studio access.'
            : error.status === 404
              ? 'The configured Gemini model was not found. Check GEMINI_ADMIN_CHAT_MODEL.'
              : error.status === 429
                ? 'Gemini rate limit or quota was reached. Check the project quota and retry later.'
                : error.status === 503
                  ? 'Gemini is temporarily busy. Retry shortly.'
                  : `Gemini request failed (${error.status}). Check the backend log for details.`
        console.error('Admin Chatbot provider detail:', providerMessage)
        res.status(error.status === 429 ? 429 : 503).json({ message })
        return
      }
      const status =
        reason === 'Chat session not found'
          ? 404
          : reason === 'Admin not found'
            ? 403
            : reason.includes('required') || reason.includes('characters or fewer')
              ? 400
              : reason.includes('AI model')
                ? 503
                : 500
      res.status(status).json({ message: reason })
    }
  }

  async confirm(req: Request, res: Response): Promise<void> {
    const { confirmationId } = req.body as { confirmationId?: unknown }
    if (typeof confirmationId !== 'string' || !confirmationId) {
      res.status(400).json({ message: 'confirmationId must be a string' })
      return
    }
    try {
      res.status(200).json({ data: await this.service.confirm(res.locals.user.id, confirmationId) })
    } catch (error) {
      const reason = (error as Error).message
      const status =
        reason.includes('not found') || reason.includes('does not belong')
          ? 404
          : reason.includes('already used') ||
              reason.includes('expired') ||
              reason.includes('changed since') ||
              reason.includes('no longer pending')
            ? 409
            : 400
      res.status(status).json({ message: reason })
    }
  }
}
