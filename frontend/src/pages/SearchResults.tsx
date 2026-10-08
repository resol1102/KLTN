import { useEffect, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { apiGet } from '@/utils/axiosConfig'
import { BlogPost, MovieType } from '@/types'

 type SearchUser = { id: string; fullName: string }
type SearchResults = { movies: MovieType[]; blogs: BlogPost[]; users: SearchUser[] }

export default function SearchResultsPage() {
  const [params] = useSearchParams()
  const query = params.get('q')?.trim() ?? ''
  const [results, setResults] = useState<SearchResults>({ movies: [], blogs: [], users: [] })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (query.length < 2) return
    let active = true
    setLoading(true)
    setError('')
    apiGet<SearchResults>(`/search/suggestions?q=${encodeURIComponent(query)}`)
      .then((response) => { if (active) setResults(response.data) })
      .catch((err: unknown) => { if (active) setError(err instanceof Error ? err.message : 'Search failed') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [query])

  return <main className='mx-auto w-full max-w-5xl px-5 pt-28 pb-12 text-white'>
    <h1 className='mb-2 text-2xl font-bold'>Search results</h1>
    <p className='mb-8 text-gray-400'>Results for “{query}”</p>
    {loading ? <p className='py-8 text-gray-400'>Searching…</p> : error ? <p className='py-8 text-red-400'>{error}</p> : <div className='space-y-8'>
      <ResultGroup title='Movies' empty={!results.movies.length}>
        {results.movies.map((movie) => <Link key={movie.id} to={`/movie/${movie.id}`} className='block rounded-lg bg-secondary-dark p-4 hover:bg-tertiary-dark'>{movie.title}</Link>)}
      </ResultGroup>
      <ResultGroup title='Blogs' empty={!results.blogs.length}>
        {results.blogs.map((blog) => <Link key={blog.id} to={`/blog/${blog.id}`} className='block rounded-lg bg-secondary-dark p-4 hover:bg-tertiary-dark'><span className='line-clamp-2'>{blog.content}</span><span className='mt-2 block text-xs text-gray-400'>{blog.owner.fullName}</span></Link>)}
      </ResultGroup>
      <ResultGroup title='People' empty={!results.users.length}>
        {results.users.map((user) => <Link key={user.id} to={`/profile/${user.id}`} className='block rounded-lg bg-secondary-dark p-4 hover:bg-tertiary-dark'>{user.fullName}</Link>)}
      </ResultGroup>
      {!results.movies.length && !results.blogs.length && !results.users.length && <p className='text-gray-400'>No results found.</p>}
    </div>}
  </main>
}

function ResultGroup({ title, empty, children }: { title: string; empty: boolean; children: React.ReactNode }) {
  return <section><h2 className='mb-3 text-lg font-semibold text-primary-yellow'>{title}</h2>{empty ? <p className='text-sm text-gray-500'>No {title.toLowerCase()} found.</p> : <div className='space-y-2'>{children}</div>}</section>
}