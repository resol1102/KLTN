import { useEffect, useState, type ReactNode } from 'react'
import BlogCard from './BlogCard'
import SearchBar from './shared/SearchBar'
import { Text } from './ui/typography'
import { Loader2 } from 'lucide-react'
import { BlogPost, MovieType } from '@/types'
import BlogService from '@/services/BlogService'

interface ListBlogsProps {
  userId?: string
  blogs?: BlogPost[]
  showSearchBar?: boolean
  composer?: ReactNode
}

const ListBlogs = ({ userId, blogs: propBlogs, showSearchBar = false, composer }: ListBlogsProps) => {
  const [blogs, setBlogs] = useState<BlogPost[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (propBlogs) {
      setBlogs(propBlogs)
      setLoading(false)
      return
    }

    const fetchBlogs = async () => {
      setLoading(true)
      setError(null)
      try {
        const response = await BlogService.getAllBlogs()
        if (!Array.isArray(response.data)) throw new Error('Invalid response format from server')
        setBlogs(response.data)
      } catch (err: unknown) {
        setError((err as Error).message)
      } finally {
        setLoading(false)
      }
    }

    void fetchBlogs()
  }, [propBlogs])

  const handleSearch = (searchResults: string | MovieType[] | BlogPost[]) => {
    if (!Array.isArray(searchResults)) return
    if (searchResults.length === 0 || 'content' in searchResults[0]) {
      setBlogs(searchResults as BlogPost[])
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
        blogs.map((blog, index) => (
          <BlogCard
            key={blog.id}
            blog={blog}
            isFirst={index === 0}
            isLast={index === blogs.length - 1}
            userId={userId}
          />
        ))
      )}
    </div>
  )
}

export default ListBlogs