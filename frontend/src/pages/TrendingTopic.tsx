import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { apiGet } from '@/utils/axiosConfig'

type TopicBlog = {
  topicId: string
  label: string
  blogId: string
  blogScore: number
  isRepresentative: number | boolean
  content: string
  dateCreated: string
  ownerId: string
  ownerName: string
}

export default function TrendingTopicPage() {
  const { topicId } = useParams<{ topicId: string }>()
  const [blogs, setBlogs] = useState<TopicBlog[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!topicId) return
    let active = true
    setLoading(true)
    setError('')
    apiGet<{ data: TopicBlog[] }>(`/trending/topics/${encodeURIComponent(topicId)}/blogs`)
      .then((response) => {
        if (active) setBlogs(response.data.data)
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Could not load this topic.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [topicId])

  const label = blogs[0]?.label ?? 'Trending topic'

  return (
    <main className='mx-auto min-h-screen w-full max-w-5xl px-5 pb-12 pt-28 text-white'>
      <Link to='/' className='mb-6 inline-flex items-center gap-2 text-sm text-gray-400 hover:text-primary-yellow'>
        <ArrowLeft size={16} /> Back to home
      </Link>
      <header className='mb-7 border-b border-tertiary-dark pb-5'>
        <p className='mb-2 text-xs font-semibold uppercase tracking-widest text-primary-yellow'>Trending topic</p>
        <h1 className='text-3xl font-bold'>{label}</h1>
        {!loading && !error && <p className='mt-2 text-sm text-gray-400'>{blogs.length} {blogs.length === 1 ? 'blog' : 'blogs'} in this topic</p>}
      </header>

      {loading ? (
        <div className='flex justify-center py-14'><Loader2 className='h-7 w-7 animate-spin text-primary-yellow' /></div>
      ) : error ? (
        <p role='alert' className='rounded-lg bg-secondary-dark p-5 text-red-300'>{error}</p>
      ) : blogs.length === 0 ? (
        <p className='rounded-lg bg-secondary-dark p-5 text-gray-400'>No published blogs are available for this topic.</p>
      ) : (
        <section aria-label={`Blogs about ${label}`} className='overflow-hidden rounded-2xl bg-secondary-dark'>
          {blogs.map((blog, index) => (
            <article key={blog.blogId} className={`px-5 py-5 ${index > 0 ? 'border-t border-tertiary-dark' : ''}`}>
              <div className='mb-3 flex flex-wrap items-center gap-x-2 text-sm'>
                <Link to={`/profile/${blog.ownerId}`} className='font-medium text-white hover:text-primary-yellow'>{blog.ownerName}</Link>
                <span className='text-gray-500'>·</span>
                <time dateTime={blog.dateCreated} className='text-xs text-gray-500'>{new Date(blog.dateCreated).toLocaleString()}</time>
                {Boolean(blog.isRepresentative) && <span className='rounded-full bg-primary-yellow/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-yellow'>Topic representative</span>}
              </div>
              <p className='whitespace-pre-wrap break-words leading-7 text-gray-100'>{blog.content}</p>
            </article>
          ))}
        </section>
      )}
    </main>
  )
}
