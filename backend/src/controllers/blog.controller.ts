import { Request, Response } from 'express'
import { BlogService } from '~/services/blog.service'
import { InteractionLogService } from '~/services/interactionLog.service'

export class BlogController {
  constructor(
    private blogService: BlogService,
    private interactionLogService?: InteractionLogService,
  ) {}

  async getAllBlogs(req: Request, res: Response): Promise<void> {
    try {
      const user = res.locals.user
      const userId = user?.id ?? ''
      const page = Math.max(1, parseInt(req.query.page as string) || 1)
      const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 10))
      const { blogs, total } = await this.blogService.getAllBlogs(userId, page, limit)
      res.status(200).json({ data: blogs, total, page, limit, hasMore: page * limit < total })
    } catch (error) {
      console.error('Error fetching blogs:', error)
      res.status(500).json({ message: 'Internal server error' })
    }
  }

  async getBlogById(req: Request, res: Response): Promise<void> {
    try {
      const { blogId } = req.params
      const user = res.locals.user
      const userId = user?.id ?? ''
      const blog = await this.blogService.getBlogById(blogId, userId)

      if (!blog) {
        res.status(404).json({ message: 'Blog not found' })
        return
      }

      await this.interactionLogService?.recordSafely({
        action: 'VIEW',
        targetType: 'BLOG',
        targetId: blogId,
        userId: user?.id,
        sessionId: req.header('x-session-id')?.slice(0, 128),
      })

      res.status(200).json(blog)
    } catch (error) {
      console.error('Error fetching blog:', error)
      res.status(500).json({ message: 'Internal server error' })
    }
  }

  async createBlog(req: Request, res: Response): Promise<void> {
    try {
      const { content, tags, images } = req.body
      const user = res.locals.user
      const userId = user.id
      const blog = await this.blogService.createBlog({
        content,
        userId,
        tags,
        images,
      })

      res.status(201).json(blog)
    } catch (error) {
      console.error('Error creating blog:', error)
      res.status(500).json({
        message: (error as Error).message || 'Internal server error',
      })
    }
  }

  async updateBlog(req: Request, res: Response): Promise<void> {
    try {
      const { blogId } = req.params
      const { content, tags, images } = req.body
      const user = res.locals.user
      const userId = user.id

      const updatedBlog = await this.blogService.updateBlog(blogId, userId, {
        content,
        tags,
        images,
      })

      res.status(200).json(updatedBlog)
    } catch (error) {
      console.error('Error updating blog:', error)
      const message = (error as Error).message
      if (message === 'Blog not found') {
        res.status(404).json({ message })
      } else if (message === 'You do not have permission to edit this blog') {
        res.status(403).json({ message })
      } else {
        res.status(400).json({ message })
      }
    }
  }

  async deleteBlog(req: Request, res: Response): Promise<void> {
    try {
      const { blogId } = req.params
      const user = res.locals.user
      const userId = user.id

      await this.blogService.deleteBlog(blogId, userId)
      res.status(200).json({ message: 'Blog deleted successfully' })
    } catch (error) {
      console.error('Error deleting blog:', error)

      const message = (error as Error).message

      if (message === 'You do not have permission to delete this blog') {
        res.status(403).json({ message })
      } else if (message === 'Blog not found') {
        res.status(404).json({ message })
      } else {
        res.status(400).json({ message })
      }
    }
  }
  async searchBlogs(req: Request, res: Response): Promise<void> {
    try {
      const { q: query } = req.query
      const user = res.locals.user
      const userId = user?.id ?? ''
      console.log('Search query:', query)
      if (!query || typeof query !== 'string') {
        res.status(400).json({ message: 'Search query is required' })
        return
      }

      const blogs = await this.blogService.searchBlogs(query, userId)
      res.status(200).json(blogs)
    } catch (error) {
      console.error('Error searching blogs:', error)
      res.status(500).json({ message: 'Internal server error' })
    }
  }
}
