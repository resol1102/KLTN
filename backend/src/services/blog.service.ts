import { Blog } from '~/models/blog.model'
import { BlogMedia } from '~/models/blogMedia.model'
import { BlogRepository } from '~/repositories/blog.repository'
import { RegisteredUserRepository } from '~/repositories/registeredUser.repository'
import { TagRepository } from '~/repositories/tag.repository'
import { moderationService } from '~/services/moderation.service'
import { aiSearchService } from '~/services/aiSearch.service'

interface CreateBlogDTO {
  content: string
  userId: string
  tags?: { id: string; name?: string }[]
  images?: { url: string }[]
}

interface UpdateBlogDTO {
  content?: string
  tags?: { id: string; name?: string }[]
  images?: { url: string }[]
}

interface BlogResponseDTO {
  id: string
  content: string
  dateCreated: Date
  owner: {
    id: string
    fullName?: string
  }
  tags: { id: string; name: string }[]
  imageUrls: { id: string; url: string }[]
  likeCount?: number
  commentCount?: number
  status?: string
  moderationStatus?: string
  isLiked: boolean
}

export class BlogService {
  constructor(
    private blogRepository: BlogRepository,
    private userRepository: RegisteredUserRepository,
    private tagRepository: TagRepository,
  ) {}

  async getAllBlogs(userId: string, page: number, limit: number): Promise<{ blogs: BlogResponseDTO[]; total: number }> {
    return this.blogRepository.findAll(userId, page, limit)
  }

  async getBlogById(id: string, userId: string): Promise<BlogResponseDTO | null> {
    const blog = await this.blogRepository.findById(id, userId)
    return blog
  }

  async createBlog(blogData: CreateBlogDTO): Promise<BlogResponseDTO> {
    if (!this.userRepository || !this.tagRepository) {
      throw new Error('Missing required dependencies for blog creation')
    }

    const { content, userId, tags = [], images = [] } = blogData

    // Find the user
    const user = await this.userRepository.findById(userId)
    if (!user) {
      throw new Error('User not found')
    }

    // Find all tags and update usage count
    const tagEntities = await Promise.all(
      tags.map(async (tag) => {
        const foundTag = await this.tagRepository.findById(tag.id)
        if (!foundTag) {
          throw new Error(`Tag with ID ${tag.id} not found`)
        }
        foundTag.usageCount = (foundTag.usageCount || 0) + 1
        foundTag.lastUsedDate = new Date()
        await this.tagRepository.create(foundTag)
        return foundTag
      }),
    )

    // Create new blog
    const blog = new Blog(user, content, tagEntities, [])
    // Publish immediately while the post waits for manual moderation.
    blog.status = 'PUBLISHED'

    // Create and associate blog media if any
    if (images.length > 0) {
      const mediaEntities = images.map((image) => new BlogMedia(image.url, blog))
      blog.imageUrls = mediaEntities
    }

    // Save blog with associated media (cascade: true in Blog model will save imageUrls)
    const savedBlog = await this.blogRepository.create(blog)

    // AI pre-moderation runs in the background; it never blocks the response.
    moderationService.schedule(savedBlog.getId())
    aiSearchService.scheduleBlog(savedBlog.getId())

    return {
      id: savedBlog.getId(),
      content: savedBlog.content,
      dateCreated: savedBlog.dateCreated,
      owner: { id: user.getId(), fullName: user.getFullName() },
      tags: tagEntities.map((tag) => ({ id: tag.id, name: tag.name })),
      imageUrls: savedBlog.imageUrls.map((image) => ({ id: image.id, url: image.url })),
      moderationStatus: savedBlog.moderationStatus,
      status: savedBlog.status,
    } as BlogResponseDTO
  }

  async updateBlog(blogId: string, userId: string, updateData: UpdateBlogDTO): Promise<BlogResponseDTO> {
    const blog = await this.blogRepository.findBlogById(blogId)
    if (!blog) {
      throw new Error('Blog not found')
    }
    if (blog.status === 'DELETED') {
      throw new Error('Cannot edit a deleted blog')
    }

    const ownerId = blog.getOwner?.()?.getId?.() || (blog as any).owner?.id
    if (ownerId !== userId) {
      throw new Error('You do not have permission to edit this blog')
    }

    if (updateData.content !== undefined) {
      if (!updateData.content.trim()) {
        throw new Error('Content cannot be empty')
      }
      blog.content = updateData.content.trim()
    }

    if (updateData.tags !== undefined) {
      const tagEntities = await Promise.all(
        updateData.tags.map(async (tag) => {
          const foundTag = await this.tagRepository.findById(tag.id)
          if (!foundTag) {
            throw new Error(`Tag with ID ${tag.id} not found`)
          }
          foundTag.usageCount = (foundTag.usageCount || 0) + 1
          foundTag.lastUsedDate = new Date()
          await this.tagRepository.create(foundTag)
          return foundTag
        }),
      )
      blog.tags = tagEntities
    }

    if (updateData.images !== undefined) {
      await this.blogRepository.deleteMediaByBlogId(blogId)
      blog.imageUrls = updateData.images.map((image) => new BlogMedia(image.url, blog))
    }

    blog.dateUpdated = new Date()
    const contentChanged = updateData.content !== undefined || updateData.images !== undefined
    if (contentChanged && blog.moderationStatus !== 'VIOLATED') {
      blog.moderationStatus = 'PENDING'
      blog.moderationLabel = undefined
      blog.moderationScore = undefined
      blog.moderationReason = undefined
    }
    await this.blogRepository.update(blog)
    if (contentChanged && blog.moderationStatus === 'PENDING') moderationService.schedule(blogId)
    if (contentChanged) aiSearchService.scheduleBlog(blogId)

    const updatedDTO = await this.getBlogById(blogId, userId)
    return updatedDTO as BlogResponseDTO
  }

  async deleteBlog(blogId: string, userId: string): Promise<void> {
    const blog = await this.blogRepository.findBlogById(blogId)
    if (!blog) {
      throw new Error('Blog not found')
    }

    const user = await this.userRepository.findById(userId)
    const isAdmin = user?.getRole() === 'ADMIN'
    const ownerId = blog.getOwner?.()?.getId?.() || (blog as any).owner?.id

    if (ownerId !== userId && !isAdmin) {
      throw new Error('You do not have permission to delete this blog')
    }

    blog.status = 'DELETED'
    await this.blogRepository.update(blog)
    aiSearchService.scheduleBlogRemoval(blogId)
  }

  public async getUserBlogs(userId: string, page: number): Promise<BlogResponseDTO[]> {
    try {
      const pageSize = 5
      const offset = page * pageSize
      return await this.blogRepository.findByUserId(userId, offset, pageSize)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }
  async searchBlogs(query: string, userId: string): Promise<BlogResponseDTO[]> {
    if (!query.trim()) {
      const result = await this.getAllBlogs(userId, 1, 10)
      return result.blogs
    }

    const blogs = await this.blogRepository.searchBlogs(query, userId)
    return blogs
  }
}
