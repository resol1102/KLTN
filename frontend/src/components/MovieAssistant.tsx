import { FormEvent, useState } from 'react'
import { Bot, MessageCircle, Send, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

type ChatMessage = { id: number; role: 'assistant' | 'user'; content: string }

const suggestions = ['Gợi ý phim hành động', 'Phim nhẹ nhàng cuối tuần', 'Phim giống Inception']

export default function MovieAssistant() {
  const [isOpen, setIsOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 0, role: 'assistant', content: 'Xin chào! Hãy cho mình biết bạn muốn xem thể loại phim nào.' },
  ])

  const sendMessage = (text: string) => {
    const content = text.trim()
    if (!content) return
    const id = Date.now()
    setMessages((current) => [
      ...current,
      { id, role: 'user', content },
      { id: id + 1, role: 'assistant', content: 'Movie Assistant sẽ trả lời khi API chatbot được kết nối.' },
    ])
    setDraft('')
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    sendMessage(draft)
  }

  return (
    <>
      <Button
        type='button'
        onClick={() => setIsOpen((open) => !open)}
        className='fixed bottom-5 right-5 z-40 h-14 w-14 rounded-full bg-primary-yellow text-black shadow-lg hover:bg-yellow-300'
        aria-label={isOpen ? 'Close Movie Assistant' : 'Open Movie Assistant'}
      >
        {isOpen ? <X /> : <MessageCircle />}
      </Button>
      {isOpen && (
        <section className='fixed bottom-24 right-5 z-40 flex h-[min(34rem,calc(100vh-8rem))] w-[min(24rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-tertiary-dark bg-secondary-dark text-white shadow-2xl' aria-label='Movie Assistant'>
          <header className='flex items-center gap-3 border-b border-tertiary-dark px-4 py-3'>
            <span className='rounded-full bg-primary-yellow p-2 text-black'><Bot size={18} /></span>
            <div className='min-w-0 flex-1'>
              <h2 className='font-semibold'>Movie Assistant</h2>
              <p className='text-xs text-gray-400'>Giao diện thử nghiệm · chưa kết nối AI</p>
            </div>
            <button type='button' onClick={() => setIsOpen(false)} aria-label='Close chat' className='rounded p-1 hover:bg-tertiary-dark'><X size={18} /></button>
          </header>
          <div className='flex-1 space-y-3 overflow-y-auto p-4' aria-live='polite'>
            {messages.map((message) => (
              <div key={message.id} className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${message.role === 'user' ? 'ml-auto bg-primary-yellow text-black' : 'bg-tertiary-dark text-white'}`}>
                {message.content}
              </div>
            ))}
            {messages.length === 1 && (
              <div className='flex flex-wrap gap-2 pt-2'>
                {suggestions.map((suggestion) => (
                  <button key={suggestion} type='button' onClick={() => sendMessage(suggestion)} className='rounded-full border border-tertiary-dark px-3 py-2 text-left text-xs text-gray-200 hover:border-primary-yellow'>
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
          </div>
          <form onSubmit={handleSubmit} className='flex gap-2 border-t border-tertiary-dark p-3'>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder='Nhập yêu cầu gợi ý phim…'
              className='min-w-0 flex-1 rounded-xl border border-tertiary-dark bg-black/20 px-3 py-2 text-sm outline-none focus:border-primary-yellow'
              aria-label='Message Movie Assistant'
            />
            <Button type='submit' size='icon' disabled={!draft.trim()} className='bg-primary-yellow text-black hover:bg-yellow-300' aria-label='Send message'>
              <Send size={17} />
            </Button>
          </form>
        </section>
      )}
    </>
  )
}
