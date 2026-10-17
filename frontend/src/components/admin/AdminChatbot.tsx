import { FormEvent, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Bot, Check, Loader2, MessageSquare, Plus, Send, Trash2, X } from 'lucide-react'
import axiosInstance, { apiGet } from '@/utils/axiosConfig'
import { Button } from '@/components/ui/button'

type Turn = { id: string; role: 'user' | 'assistant'; content: string; time?: string }
type PreviewItem = { id: string; label: string; detail: string }
type SessionSummary = { id: string; title: string; messageCount: number }
type Confirmation = { id: string; expiresAt: string; count: number; preview: PreviewItem[] }

const welcome: Turn = {
  id: 'welcome',
  role: 'assistant',
  content:
    'Xin chào. Bạn có thể hỏi dữ liệu người dùng, phim, blog, bình luận, report hoặc analytics bằng ngôn ngữ tự nhiên. Mọi thao tác thay đổi dữ liệu đều cần preview và xác nhận riêng.',
}

function errorMessage(error: unknown) {
  if (typeof error === 'object' && error !== null && 'response' in error) {
    const response = (error as { response?: { data?: { message?: string } } }).response
    if (response?.data?.message) return response.data.message
  }
  return error instanceof Error ? error.message : 'Không thể xử lý yêu cầu.'
}

export default function AdminChatbot() {
  const [messages, setMessages] = useState<Turn[]>([welcome])
  const [draft, setDraft] = useState('')
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [sessions, setSessions] = useState<SessionSummary[]>([])
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [preview, setPreview] = useState<PreviewItem[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const transcript = useRef<HTMLDivElement>(null)

  useEffect(() => {
    transcript.current?.scrollTo({ top: transcript.current.scrollHeight, behavior: 'smooth' })
  }, [messages, loading])

  const refreshSessions = async () => {
    try {
      const response = await apiGet<{ data: SessionSummary[] }>('/admin/chat/sessions')
      setSessions(response.data.data ?? [])
    } catch {
      /* Keep the chat usable if history is unavailable. */
    }
  }

  useEffect(() => {
    void refreshSessions()
  }, [])

  const loadSession = async (id: string) => {
    if (!id) {
      setSessionId(null)
      setMessages([welcome])
      setConfirmation(null)
      setPreview([])
      return
    }
    setLoading(true)
    setError('')
    try {
      const response = await apiGet<{
        data: { id: string; messages: Array<{ role: 'user' | 'assistant'; content: string; time: string }> }
      }>(`/admin/chat/sessions/${id}`)
      setSessionId(response.data.data.id)
      setMessages(response.data.data.messages.map((item, index) => ({ ...item, id: `${id}-${index}` })))
      setConfirmation(null)
      setPreview([])
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }

  const deleteCurrentSession = async () => {
    if (!sessionId || loading) return
    if (!window.confirm('Xóa cuộc trò chuyện này và toàn bộ lịch sử của nó?')) return
    setLoading(true)
    setError('')
    try {
      await axiosInstance.delete(`/admin/chat/sessions/${sessionId}`)
      setSessions((current) => current.filter((session) => session.id !== sessionId))
      setSessionId(null)
      setMessages([welcome])
      setConfirmation(null)
      setPreview([])
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const message = draft.trim()
    if (!message || loading) return
    const userTurn: Turn = { id: `user-${Date.now()}`, role: 'user', content: message, time: new Date().toISOString() }
    setMessages((current) => [...current, userTurn])
    setDraft('')
    setError('')
    setConfirmation(null)
    setPreview([])
    setLoading(true)
    try {
      const response = await axiosInstance.post(
        '/admin/chat/messages',
        { message, sessionId: sessionId ?? undefined },
        { timeout: 30000 },
      )
      const result = response.data.data as {
        sessionId: string
        reply: string
        preview?: PreviewItem[]
        confirmation?: Confirmation | null
      }
      setSessionId(result.sessionId)
      setMessages((current) => [
        ...current,
        { id: `assistant-${Date.now()}`, role: 'assistant', content: result.reply, time: new Date().toISOString() },
      ])
      setPreview(result.preview ?? [])
      setConfirmation(result.confirmation ?? null)
      await refreshSessions()
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }

  const confirm = async () => {
    if (!confirmation || loading) return
    setLoading(true)
    setError('')
    try {
      const response = await axiosInstance.post('/admin/chat/confirm', { confirmationId: confirmation.id })
      const result = response.data.data as { action: string; affectedCount: number }
      setMessages((current) => [
        ...current,
        {
          id: `confirmed-${Date.now()}`,
          role: 'assistant',
          content: `Đã thực hiện ${result.action}: ${result.affectedCount} mục. Thao tác đã được ghi vào audit log.`,
          time: new Date().toISOString(),
        },
      ])
      setConfirmation(null)
      setPreview([])
      await refreshSessions()
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }

  const newChat = () => {
    setSessionId(null)
    setMessages([welcome])
    setConfirmation(null)
    setPreview([])
    setError('')
  }

  return (
    <>
      {open && <div className='fixed inset-0 z-[79] bg-black/10 md:hidden' onClick={() => setOpen(false)} />}
      {open && (
        <section
          aria-label='Admin chatbot'
          className='fixed bottom-24 right-5 z-[80] flex h-[min(42rem,calc(100vh-8rem))] w-[min(32rem,calc(100vw-2.5rem))] flex-col gap-3 rounded-2xl border bg-slate-50 p-3 text-slate-900 shadow-2xl'
        >
          <header className='grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border bg-white p-3'>
            <span className='rounded-full bg-primary-yellow p-2 text-black'>
              <Bot size={20} />
            </span>
            <div className='min-w-0'>
              <h1 className='text-lg font-semibold'>Admin Chatbot</h1>
            </div>
            <select
              aria-label='Admin chat history'
              className='col-span-2 min-w-0 w-full rounded-md border bg-white px-2 py-2 text-sm'
              value={sessionId ?? ''}
              onChange={(event) => void loadSession(event.target.value)}
            >
              <option value=''>Chat mới</option>
              {sessions.map((session) => (
                <option key={session.id} value={session.id}>
                  {session.title} ({session.messageCount})
                </option>
              ))}
            </select>
            <div className='col-span-2 flex items-center justify-end gap-2'>
              <Button
                type='button'
                variant='outline'
                onClick={() => void deleteCurrentSession()}
                disabled={!sessionId || loading}
                aria-label='Delete selected admin chat'
                title='Xóa cuộc trò chuyện đang chọn'
              >
                <Trash2 size={16} />
              </Button>
              <Button type='button' variant='outline' onClick={newChat} aria-label='New admin chat'>
                <Plus size={16} />
              </Button>
              <Button type='button' variant='ghost' onClick={() => setOpen(false)} aria-label='Close admin chat'>
                <X size={18} />
              </Button>
            </div>
          </header>
          <div
            ref={transcript}
            className='min-h-0 flex-1 space-y-3 overflow-y-auto rounded-xl border bg-white p-4'
            aria-live='polite'
          >
            {messages.map((message) => (
              <div
                key={message.id}
                className={`max-w-[90%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm ${message.role === 'user' ? 'ml-auto bg-slate-900 text-white' : 'bg-slate-100 text-slate-900'}`}
              >
                {message.content}
              </div>
            ))}
            {loading && (
              <div className='flex items-center gap-2 text-sm text-slate-500'>
                <Loader2 size={16} className='animate-spin' /> Đang xử lý…
              </div>
            )}
            {preview.length > 0 && (
              <div className='rounded-xl border border-amber-300 bg-amber-50 p-4'>
                <div className='mb-3 flex items-center gap-2 font-semibold text-amber-900'>
                  <AlertTriangle size={18} /> Preview — {preview.length} mục
                </div>
                <div className='max-h-64 space-y-2 overflow-y-auto'>
                  {preview.map((item) => (
                    <div key={item.id} className='rounded-lg border border-amber-200 bg-white p-3 text-sm'>
                      <div className='font-medium'>{item.label}</div>
                      <p className='mt-1 text-slate-600'>{item.detail}</p>
                      <code className='mt-1 block text-xs text-slate-400'>{item.id}</code>
                    </div>
                  ))}
                </div>
                {confirmation && (
                  <div className='mt-3 flex flex-wrap items-center justify-between gap-3'>
                    <p className='text-xs text-amber-800'>
                      Confirmation chỉ áp dụng đúng danh sách trên và hết hạn sau 5 phút.
                    </p>
                    <Button
                      type='button'
                      onClick={() => void confirm()}
                      disabled={loading}
                      className='bg-red-700 text-white hover:bg-red-800'
                    >
                      <Check size={16} className='mr-2' /> Xác nhận thao tác
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
          {error && (
            <p role='alert' className='rounded-md bg-red-50 p-3 text-sm text-red-700'>
              {error}
            </p>
          )}
          <form onSubmit={send} className='flex gap-2 rounded-xl border bg-white p-3'>
            <MessageSquare className='mt-2 text-slate-400' size={18} />
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={1200}
              rows={2}
              disabled={loading}
              placeholder='Ví dụ: Có bao nhiêu phim? Liệt kê 10 blog bị ẩn mới nhất.'
              className='min-w-0 flex-1 resize-y bg-transparent p-2 text-sm outline-none'
              aria-label='Admin chatbot message'
            />
            <Button type='submit' disabled={!draft.trim() || loading} aria-label='Send admin chat'>
              <Send size={17} />
            </Button>
          </form>
        </section>
      )}
      <Button
        type='button'
        onClick={() => setOpen((value) => !value)}
        className='fixed bottom-5 right-5 z-[80] h-14 w-14 rounded-full bg-primary-yellow p-0 text-slate-950 shadow-xl hover:bg-amber-300'
        aria-label={open ? 'Close admin chatbot' : 'Open admin chatbot'}
        title='Admin Chatbot'
      >
        {open ? <X size={23} /> : <Bot size={25} />}
      </Button>
    </>
  )
}
