import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import BlogCard from './BlogCard'
import SearchBar from './shared/SearchBar'
import { Text } from './ui/typography'
import { Loader2 } from 'lucide-react'
import { BlogPost, MovieType } from '@/types'
import BlogService from '@/services/BlogService'

const LIMIT = 10

interface ListBlogsProps {
  userId?: string
  blogs?: BlogPost[]
  showSearchBar?: boolean
  composer?: ReactNode
}

const ListBlogs = ({ userId, blogs: propBlogs, showSearchBar = false, composer }: ListBlogsProps) => {
  const [blogs, setBlogs] = useState<BlogPost[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isSearching, setIsSearching] = useState(false)

  // Sentinel for IntersectionObserver
  const sentinelRef = useRef<HTMLDivElement>(null)

  const fetchBlogs = useCallback(async (pageNum: number, replace = false) => {
    try {
      if (pageNum === 1) setLoading(true)
      else setLoadingMore(true)
      setError(null)

      const result = await BlogService.getAllBlogs(pageNum, LIMIT)
      setBlogs((prev) => (replace ? result.data : [...prev, ...result.data]))
      setHasMore(result.hasMore)
      setPage(pageNum)
    } catch (err: unknown) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }, [])

  useEffect(() => {
    if (propBlogs) {
      setBlogs(propBlogs)
      setLoading(false)
      setHasMore(false)
      return
    }
    void fetchBlogs(1, true)
  }, [propBlogs, fetchBlogs])

  // IntersectionObserver: load more when sentinel enters viewport
  useEffect(() => {
    if (!sentinelRef.current || propBlogs || isSearching) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loadingMore && !loading) {
          void fetchBlogs(page + 1)
        }
      },
      { threshold: 0.1 },
    )
    observer.observe(sentinelRef.current)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, loading, page, fetchBlogs, propBlogs, isSearching])

  const handleSearch = (searchResults: string | MovieType[] | BlogPost[]) => {
    if (!Array.isArray(searchResults)) {
      // Empty search — reset to feed
      setIsSearching(false)
      void fetchBlogs(1, true)
      return
    }
    if (searchResults.length === 0 || 'content' in searchResults[0]) {
      setBlogs(searchResults as BlogPost[])
      setIsSearching(true)
      setHasMore(false)
      setError(null)
    }
  }

  return (
    <div className='flex w-full flex-col items-center justify-center'>
      {showSearchBar && (
        <div className='mb-6 w-full'>
          <SearchBar
            searchType='blogs'
            placeholder='Search blogs by content or tag...'
            onSearch={handleSearch}
          />
        </div>
      )}
      {composer && <div className='mb-6 w-full overflow-hidden rounded-lg border border-tertiary-dark'>{composer}</div>}

      {loading ? (
        <div className='flex items-center justify-center py-12'>
          <Loader2 className='h-8 w-8 animate-spin text-primary-yellow' />
        </div>
      ) : error ? (
        <div className='flex items-center justify-center py-12'>
          <Text className='text-red-400'>{error}</Text>
        </div>
      ) : blogs.length === 0 ? (
        <div className='flex items-center justify-center py-10'>
          <Text className='text-muted-foreground'>No blogs found</Text>
        </div>
      ) : (
        <>
          {blogs.map((blog, index) => (
            <BlogCard
              key={blog.id}
              blog={blog}
              isFirst={index === 0}
              isLast={index === blogs.length - 1}
              userId={userId}
            />
          ))}

          {/* Sentinel for infinite scroll */}
          {!propBlogs && !isSearching && (
            <div ref={sentinelRef} className='flex items-center justify-center py-8 w-full'>
              {loadingMore && <Loader2 className='h-8 w-8 animate-spin text-primary-yellow' />}
              {!hasMore && blogs.length > 0 && (
                <Text className='text-muted-foreground text-sm'>You've reached the end</Text>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default ListBlogs