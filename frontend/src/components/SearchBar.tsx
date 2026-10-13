import { FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Clock3, Flame, Loader2, Search, UserRound, X } from 'lucide-react'
import { MovieType, BlogPost } from '@/types'
import { apiGet, apiPost } from '@/utils/axiosConfig'

type SearchUser = { id: string; fullName: string }
type SearchSuggestions = { movies: MovieType[]; blogs: BlogPost[]; users: SearchUser[] }
type TrendingSearch = { query: string; count: number }
type TrendingTopic = { id: string; label: string; blogCount: number; representativeBlog: { id: string; content: string; ownerId: string; ownerName: string } | null }

const RECENT_SEARCH_KEY = 'hdmovie-recent-searches'
const EMPTY_SUGGESTIONS: SearchSuggestions = { movies: [], blogs: [], users: [] }

function getGuestRecentSearches(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECENT_SEARCH_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 8) : []
  } catch {
    return []
  }
}

export function SearchBar({
  placeholder,
  onExpandChange,
}: {
  placeholder: string
  onExpandChange: (expanded: boolean) => void
}) {
  const [isExpanded, setIsExpanded] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<SearchSuggestions>(EMPTY_SUGGESTIONS)
  const [recentSearches, setRecentSearches] = useState<string[]>([])
  const [trendingSearches, setTrendingSearches] = useState<TrendingSearch[]>([])
  const [trendingTopics, setTrendingTopics] = useState<TrendingTopic[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const requestNumber = useRef(0)
  const navigate = useNavigate()
  const showPanel = isExpanded && isFocused
  const hasSuggestions = suggestions.movies.length + suggestions.blogs.length + suggestions.users.length > 0

  const closeSearch = () => {
    setIsExpanded(false)
    setIsFocused(false)
    onExpandChange(false)
  }

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) closeSearch()
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  useEffect(() => {
    if (!isExpanded) return
    inputRef.current?.focus()
    const token = localStorage.getItem('access-token')
    setRecentSearches(getGuestRecentSearches())
    apiGet<TrendingSearch[]>('/search/trending')
      .then((response) => setTrendingSearches(response.data))
      .catch(() => setTrendingSearches([]))
    apiGet<{ data: { topics: TrendingTopic[] } }>('/trending/topics?limit=5')
      .then((response) => setTrendingTopics(response.data.data.topics ?? []))
      .catch(() => setTrendingTopics([]))
    if (token) {
      apiGet<string[]>('/search/recent')
        .then((response) => setRecentSearches(response.data))
        .catch(() => setRecentSearches(getGuestRecentSearches()))
    }
  }, [isExpanded])

  useEffect(() => {
    const trimmedQuery = query.trim()
    if (!isExpanded || trimmedQuery.length < 2) {
      setSuggestions(EMPTY_SUGGESTIONS)
      setIsLoading(false)
      return
    }

    const currentRequest = ++requestNumber.current
    const timeout = window.setTimeout(async () => {
      setIsLoading(true)
      try {
        const response = await apiGet<SearchSuggestions>(`/search/suggestions?q=${encodeURIComponent(trimmedQuery)}`)
        if (currentRequest === requestNumber.current) setSuggestions(response.data)
      } catch {
        if (currentRequest === requestNumber.current) setSuggestions(EMPTY_SUGGESTIONS)
      } finally {
        if (currentRequest === requestNumber.current) setIsLoading(false)
      }
    }, 300)

    return () => window.clearTimeout(timeout)
  }, [query, isExpanded])

  const rememberSearch = async (value: string) => {
    const normalized = value.trim().replace(/\s+/g, ' ')
    if (normalized.length < 2) return
    const previous = getGuestRecentSearches().filter((item) => item.toLowerCase() !== normalized.toLowerCase())
    const next = [normalized, ...previous].slice(0, 8)
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next))
    setRecentSearches(next)
    if (localStorage.getItem('access-token')) {
      try {
        await apiPost('/search/history', { query: normalized })
      } catch {
        // Keep local history available if history persistence is temporarily unavailable.
      }
    }
  }

  const submitSearch = (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault()
    const normalized = query.trim()
    if (normalized.length < 2) return
    void rememberSearch(normalized)
    closeSearch()
    navigate(`/search?q=${encodeURIComponent(normalized)}`)
  }

  const selectRecent = (value: string) => {
    setQuery(value)
    setIsFocused(true)
    inputRef.current?.focus()
  }

  const selectMovie = (movie: MovieType) => {
    void rememberSearch(query)
    closeSearch()
    navigate(`/movie/${movie.id}`)
  }

  const selectBlog = (blog: BlogPost) => {
    void rememberSearch(query)
    closeSearch()
    navigate(`/blog/${blog.id}`)
  }

  const selectUser = (user: SearchUser) => {
    void rememberSearch(query)
    closeSearch()
    navigate(`/profile/${user.id}`)
  }

  const openTopic = (topicId: string) => {
    closeSearch()
    navigate(`/trending/topics/${topicId}`)
  }

  return (
    <div ref={rootRef} className='relative flex items-center'>
      <form
        onSubmit={submitSearch}
        className={`flex items-center rounded-md bg-transparent text-white transition-all duration-300 ${isExpanded ? 'w-[min(32rem,calc(100vw-1.5rem))] ring-2 ring-primary-yellow' : 'w-10'} `}
      >
        <button
          type='button'
          onClick={() => {
            setIsExpanded(true)
            setIsFocused(true)
            onExpandChange(true)
          }}
          aria-label='Open global search'
          className='rounded-full p-2 transition-colors hover:bg-white/10 focus:outline-none'
        >
          <Search className='h-5 w-5 cursor-pointer' />
        </button>
        {isExpanded && (
          <>
            <input
              ref={inputRef}
              value={query}
              onFocus={() => setIsFocused(true)}
              onChange={(event) => setQuery(event.target.value)}
              type='search'
              placeholder={placeholder}
              aria-label='Search movies, blogs, and users'
              className='w-full flex-grow bg-transparent p-2 text-white focus:outline-none'
            />
            {query && (
              <button type='button' onClick={() => setQuery('')} aria-label='Clear search' className='mr-2 text-gray-300 hover:text-white'>
                <X size={16} />
              </button>
            )}
          </>
        )}
      </form>

      {showPanel && (
        <div className='absolute right-0 top-full z-[1100] mt-2 max-h-[min(70vh,36rem)] w-[min(32rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border border-tertiary-dark bg-secondary-dark p-3 text-white shadow-2xl'>
          {query.trim().length >= 2 ? (
            <>
              {isLoading && <div className='flex items-center gap-2 px-2 py-3 text-sm text-gray-400'><Loader2 size={16} className='animate-spin' /> Searching…</div>}
              {!isLoading && !hasSuggestions && <p className='px-2 py-3 text-sm text-gray-400'>No matching movies, blogs, or users.</p>}
              {suggestions.movies.length > 0 && <SearchGroup title='Movies' icon={<Search size={15} />}>
                {suggestions.movies.map((movie) => <SearchItem key={movie.id} onClick={() => selectMovie(movie)}>{movie.title}</SearchItem>)}
              </SearchGroup>}
              {suggestions.blogs.length > 0 && <SearchGroup title='Blogs' icon={<Search size={15} />}>
                {suggestions.blogs.map((blog) => <SearchItem key={blog.id} onClick={() => selectBlog(blog)}>{blog.content}</SearchItem>)}
              </SearchGroup>}
              {suggestions.users.length > 0 && <SearchGroup title='People' icon={<UserRound size={15} />}>
                {suggestions.users.map((user) => <SearchItem key={user.id} onClick={() => selectUser(user)}>{user.fullName}</SearchItem>)}
              </SearchGroup>}
              <button type='button' onClick={() => submitSearch()} className='mt-2 w-full rounded-lg border border-tertiary-dark px-3 py-2 text-sm text-primary-yellow hover:bg-tertiary-dark'>
                See all results for “{query.trim()}”
              </button>
            </>
          ) : (
            <>
              {trendingTopics.length > 0 && <SearchGroup title='Trending topics' icon={<Flame size={15} />}>
                {trendingTopics.slice(0, 5).map((topic) => {
                  const preview = topic.representativeBlog?.content?.trim() ?? ''
                  const shortPreview = preview.length > 140 ? `${preview.slice(0, 140).trimEnd()}...` : preview
                  return <button key={topic.id} type='button' onClick={() => openTopic(topic.id)} className='block w-full rounded-lg px-3 py-2 text-left hover:bg-tertiary-dark'>
                    <span className='block text-sm font-semibold text-white'>{topic.label} <span className='text-xs font-normal text-gray-400'>({topic.blogCount})</span></span>
                    {shortPreview && <span className='mt-0.5 block text-xs italic text-gray-400'>{shortPreview}</span>}
                  </button>
                })}
              </SearchGroup>}
              {recentSearches.length > 0 && <SearchGroup title='Recent searches' icon={<Clock3 size={15} />}>
                {recentSearches.map((item) => <SearchItem key={item} onClick={() => selectRecent(item)}>{item}</SearchItem>)}
              </SearchGroup>}
              {trendingSearches.length > 0 && <SearchGroup title='Trending this week' icon={<Flame size={15} />}>
                {trendingSearches.map((item) => <SearchItem key={item.query} onClick={() => selectRecent(item.query)}>{item.query}</SearchItem>)}
              </SearchGroup>}
              {recentSearches.length === 0 && trendingSearches.length === 0 && trendingTopics.length === 0 && <p className='px-2 py-3 text-sm text-gray-400'>Search movies, blogs, or people.</p>}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function SearchGroup({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return <section className='py-1'>
    <h3 className='flex items-center gap-2 px-2 py-2 text-xs font-semibold uppercase tracking-wide text-gray-400'>{icon}{title}</h3>
    <div>{children}</div>
  </section>
}

function SearchItem({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return <button type='button' onClick={onClick} className='block w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-tertiary-dark'>
    {children}
  </button>
}
