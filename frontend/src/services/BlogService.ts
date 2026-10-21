import { apiDelete, apiGet, apiPost, apiPut } from '@/utils/axiosConfig'
import { BlogPost } from '@/types'

export interface CreateBlogPostRequest {
  content: string
  tags?: { id: string }[]
  images?: { url: string }[]
}

export interface UpdateBlogPostRequest {
  content?: string
  tags?: { id: string }[]
  images?: { url: string }[]
}

export interface ApiResponse<T> {
  data: T
  status: string
}

/**
 * Service for handling all blog-related API requests
 */
export interface BlogsPaginatedResponse {
  data: BlogPost[]
  total: number
  page: number
  limit: number
  hasMore: boolean
}

export const blogService = {
  /**
   * Fetch blog posts with pagination (infinite scroll)
   */
  getAllBlogs: async (page = 1, limit = 10): Promise<BlogsPaginatedResponse> => {
    const res = await apiGet<BlogsPaginatedResponse>(`/blogs?page=${page}&limit=${limit}`)
    return res.data
  },

  /**
   * Fetch a specific blog post by ID
   */
  getBlogById: async (blogId: string) => {
    return await apiGet<BlogPost>(`/blogs/${blogId}`)
  },

  /**
   * Search blogs by content or tag
   */
  searchBlogs: async (query: string) => {
    return await apiGet<BlogPost[]>(`/blogs/search?q=${encodeURIComponent(query)}`)
  },

  /**
   * Create a new blog post
   */
  createBlog: async (blogData: CreateBlogPostRequest) => {
    return await apiPost<BlogPost, CreateBlogPostRequest>('/blogs', blogData)
  },

  /**
   * Delete a blog post
   */
  deleteBlog: async (blogId: string) => {
    return await apiDelete<void>(`/blogs/${blogId}`)
  },

  /**
   * Update an existing blog post
   */
  updateBlog: async (blogId: string, blogData: UpdateBlogPostRequest) => {
    return await apiPut<BlogPost>(`/blogs/${blogId}`, blogData)
  },
}

export default blogService

