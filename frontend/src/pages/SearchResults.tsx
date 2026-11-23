import { useEffect, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { apiGet } from '@/utils/axiosConfig'
import { BlogPost, MovieType } from '@/types'

type SearchUser = { id: string; fullName: string }
type SearchResults = { movies: MovieType[]; blogs: BlogPost[]; users: SearchUser[] }

type Evidence = { kind: string; ts: number | null; snippet: string | null; similarity: number }
type AiMovie = MovieType & { score: number; evidence: Evidence[] }
type AiBlog = {
  id: string
  content: string
  owner: { id: string; fullName: string | null }
  imageUrl: string | null
  score: number
  evidence: Evidence[]
}
type AiResults = { translatedQuery?: string; movies: AiMovie[]; blogs: AiBlog[] }

const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

function describeEvidence(item: Evidence): string {
  const at = item.ts !== null && item.ts >= 0 ? ` at ${formatTime(item.ts)}` : ''
  if (item.kind === 'keyframe') return `Matching trailer scene${at}`
  if (item.kind === 'image') return 'Matching image in the post'
  if (item.kind === 'transcript') return `Trailer dialogue${at}: “${item.snippet ?? ''}”`
  if (item.kind === 'description') return `Synopsis: “${item.snippet ?? ''}”`
  return `Post text: “${item.snippet ?? ''}”`
}

export default function SearchResultsPage() {
  const [params, setParams] = useSearchParams()
  const query = params.get('q')?.trim() ?? ''
  const mode = params.get('mode') === 'ai' ? 'ai' : 'keyword'
  const [draft, setDraft] = useState(query)
  const [results, setResults] = useState<SearchResults>({ movies: [], blogs: [], users: [] })
  const [aiResults, setAiResults] = useState<AiResults>({ movies: [], blogs: [] })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => setDraft(query), [query])

  useEffect(() => {
    if (query.length < 2) return
    let active = true
    setLoading(true)
    setError('')
    const request =
      mode === 'ai'
        ? apiGet<AiResults>(`/ai-search?q=${encodeURIComponent(query)}&type=all&limit=10`).then((response) => {
            if (active) setAiResults(response.data)
          })
        : apiGet<SearchResults>(`/search/suggestions?q=${encodeURIComponent(query)}`).then((response) => {
            if (active) setResults(response.data)
          })
    request
      .catch((err: unknown) => {
        if (!active) return
        const status = (err as { response?: { status?: number } })?.response?.status
        setError(
          mode === 'ai' && status === 503
            ? 'AI search is temporarily unavailable. Try keyword search instead.'
            : err instanceof Error
              ? err.message
              : 'Search failed',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [query, mode])

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const value = draft.trim()
    if (value.length >= 2) setParams({ q: value, mode })
  }
  const switchMode = (next: 'keyword' | 'ai') => query && setParams({ q: query, mode: next })

  return (
    <main className='mx-auto w-full max-w-5xl px-5 pt-28 pb-12 text-white'>
      <h1 className='mb-4 text-2xl font-bold'>Search results</h1>
      <form onSubmit={submit} className='mb-4 flex gap-2'>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={300}
          placeholder={mode === 'ai' ? 'Describe a scene, mood, dialogue or theme…' : 'Search movies, posts, people…'}
          className='flex-1 rounded-lg bg-secondary-dark px-4 py-2 text-white outline-none focus:ring-2 focus:ring-primary-yellow'
        />
        <button type='submit' className='rounded-lg bg-primary-yellow px-4 py-2 font-semibold text-black'>
          Search
        </button>
      </form>
      <div className='mb-6 flex gap-2'>
        {(['keyword', 'ai'] as const).map((tab) => (
          <button
            key={tab}
            type='button'
            onClick={() => switchMode(tab)}
            className={`rounded-full px-4 py-1 text-sm ${mode === tab ? 'bg-primary-yellow text-black' : 'bg-secondary-dark text-gray-300 hover:bg-tertiary-dark'}`}
          >
            {tab === 'ai' ? 'AI Search' : 'Keyword'}
          </button>
        ))}
      </div>
      <p className='mb-8 text-gray-400'>
        Results for “{query}”
        {mode === 'ai' && aiResults.translatedQuery && aiResults.translatedQuery !== query && (
          <span className='ml-2 text-xs text-gray-500'>(understood as “{aiResults.translatedQuery}”)</span>
        )}
      </p>
      {loading ? (
        <p className='py-8 text-gray-400'>Searching…</p>
      ) : error ? (
        <p className='py-8 text-red-400'>{error}</p>
      ) : mode === 'ai' ? (
        <div className='space-y-8'>
          <ResultGroup title='Movies' empty={!aiResults.movies.length}>
            {aiResults.movies.map((movie) => (
              <Link
                key={movie.id}
                to={`/movie/${movie.id}`}
                className='flex gap-4 rounded-lg bg-secondary-dark p-4 hover:bg-tertiary-dark'
              >
                {movie.posterSource && (
                  <img src={movie.posterSource} alt='' className='h-24 w-16 flex-none rounded object-cover' />
                )}
                <span className='min-w-0'>
                  <span className='block font-semibold'>
                    {movie.title} {movie.releaseYear ? `(${String(movie.releaseYear).slice(0, 4)})` : ''}
                  </span>
                  <EvidenceList evidence={movie.evidence} />
                </span>
              </Link>
            ))}
          </ResultGroup>
          <ResultGroup title='Community discussions' empty={!aiResults.blogs.length}>
            {aiResults.blogs.map((blog) => (
              <Link
                key={blog.id}
                to={`/blog/${blog.id}`}
                className='flex gap-4 rounded-lg bg-secondary-dark p-4 hover:bg-tertiary-dark'
              >
                {blog.imageUrl && <img src={blog.imageUrl} alt='' className='h-20 w-20 flex-none rounded object-cover' />}
                <span className='min-w-0'>
                  <span className='line-clamp-2'>{blog.content}</span>
                  <span className='mt-1 block text-xs text-gray-400'>{blog.owner.fullName}</span>
                  <EvidenceList evidence={blog.evidence} />
                </span>
              </Link>
            ))}
          </ResultGroup>
        </div>
      ) : (
        <div className='space-y-8'>
          <ResultGroup title='Movies' empty={!results.movies.length}>
            {results.movies.map((movie) => (
              <Link
                key={movie.id}
                to={`/movie/${movie.id}`}
                className='block rounded-lg bg-secondary-dark p-4 hover:bg-tertiary-dark'
              >
                {movie.title}
              </Link>
            ))}
          </ResultGroup>
          <ResultGroup title='Blogs' empty={!results.blogs.length}>
            {results.blogs.map((blog) => (
              <Link
                key={blog.id}
                to={`/blog/${blog.id}`}
                className='block rounded-lg bg-secondary-dark p-4 hover:bg-tertiary-dark'
              >
                <span className='line-clamp-2'>{blog.content}</span>
                <span className='mt-2 block text-xs text-gray-400'>{blog.owner.fullName}</span>
              </Link>
            ))}
          </ResultGroup>
          <ResultGroup title='People' empty={!results.users.length}>
            {results.users.map((user) => (
              <Link
                key={user.id}
                to={`/profile/${user.id}`}
                className='block rounded-lg bg-secondary-dark p-4 hover:bg-tertiary-dark'
              >
                {user.fullName}
              </Link>
            ))}
          </ResultGroup>
          {!results.movies.length && !results.blogs.length && !results.users.length && (
            <p className='text-gray-400'>No results found.</p>
          )}
        </div>
      )}
    </main>
  )
}

function EvidenceList({ evidence }: { evidence: Evidence[] }) {
  if (!evidence?.length) return null
  return (
    <ul className='mt-2 space-y-1 text-xs text-gray-400'>
      {evidence.slice(0, 2).map((item, index) => (
        <li key={index} className='line-clamp-1'>
          {describeEvidence(item)}
        </li>
      ))}
    </ul>
  )
}

function ResultGroup({ title, empty, children }: { title: string; empty: boolean; children: React.ReactNode }) {
  return (
    <section>
      <h2 className='mb-3 text-lg font-semibold text-primary-yellow'>{title}</h2>
      {empty ? (
        <p className='text-sm text-gray-500'>No {title.toLowerCase()} found.</p>
      ) : (
        <div className='space-y-2'>{children}</div>
      )}
    </section>
  )
}
