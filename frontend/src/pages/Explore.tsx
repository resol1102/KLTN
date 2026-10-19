// Explore.tsx
import ListMovie from '@/components/ListMovie'
import SearchBar from '@/components/shared/SearchBar'
import Wrapper from '@/components/shared/Wrapper'
import { Button } from '@/components/ui/button'
import { getMovies } from '@/services/movieService'
import { MovieType } from '@/types'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'

const LIMIT = 12

const Explore = () => {
  const [movies, setMovies] = useState<MovieType[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isSearching, setIsSearching] = useState(false)

  // Sentinel element for IntersectionObserver
  const sentinelRef = useRef<HTMLDivElement>(null)

  const fetchMovies = useCallback(async (pageNum: number, replace = false) => {
    try {
      if (pageNum === 1) setLoading(true)
      else setLoadingMore(true)

      const result = await getMovies(pageNum, LIMIT)
      setMovies((prev) => (replace ? result.data : [...prev, ...result.data]))
      setHasMore(result.hasMore)
      setPage(pageNum)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot fetch movies')
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }, [])

  // Initial fetch
  useEffect(() => {
    void fetchMovies(1, true)
  }, [fetchMovies])

  // IntersectionObserver: load more when sentinel enters viewport
  useEffect(() => {
    if (!sentinelRef.current || isSearching) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loadingMore && !loading) {
          void fetchMovies(page + 1)
        }
      },
      { threshold: 0.1 },
    )
    observer.observe(sentinelRef.current)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, loading, page, fetchMovies, isSearching])

  const handleSearch = (value: string | MovieType[]) => {
    if (Array.isArray(value)) {
      setMovies(value)
      setIsSearching(value.length > 0)
      setHasMore(false)
    } else if (value === '') {
      setIsSearching(false)
      void fetchMovies(1, true)
    }
  }

  if (loading) {
    return (
      <Wrapper className='mt-[100px]'>
        <div className='flex items-center justify-center py-20'>
          <Loader2 className='h-10 w-10 animate-spin text-primary-yellow' />
        </div>
      </Wrapper>
    )
  }

  if (error) {
    return (
      <Wrapper className='mt-[100px]'>
        <p className='text-red-500 text-center'>{error}</p>
      </Wrapper>
    )
  }

  if (!loading && movies.length === 0) {
    return (
      <Wrapper className='mt-[150px] flex flex-col items-center justify-center'>
        <p className='text-center text-3xl text-primary-yellow font-bold tracking-widest'>Movie not found...</p>
        <a href={`/explore`}>
          <Button
            type='button'
            className={
              'bg-primary-yellow text-tertiary-dark font-semibold shadow-white-glow-down  gap-2 lg:text-lg p-3 px-10 flex'
            }
          >
            Back
          </Button>
        </a>
      </Wrapper>
    )
  }

  return (
    <div>
      <div className='flex flex-col gap-5 items-center justify-center pb-5 pt-28'>
        <Wrapper>
          <SearchBar searchType='movies' onSearch={handleSearch}></SearchBar>
          <ListMovie movies={movies}></ListMovie>

          {/* Sentinel for infinite scroll */}
          {!isSearching && (
            <div ref={sentinelRef} className='flex items-center justify-center py-8'>
              {loadingMore && <Loader2 className='h-8 w-8 animate-spin text-primary-yellow' />}
              {!hasMore && movies.length > 0 && (
                <p className='text-muted-foreground text-sm'>You've reached the end</p>
              )}
            </div>
          )}
        </Wrapper>
      </div>
    </div>
  )
}

export default Explore
