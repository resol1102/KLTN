import { CommentRepository } from '~/repositories/comment.repository'
import { RegisteredUserRepository } from '~/repositories/registeredUser.repository'
import { MovieRepository } from '~/repositories/movie.repository'
import { BlogRepository } from '~/repositories/blog.repository'
import { MovieComment } from '~/models/movieComment.model'
import { BlogComment } from '~/models/blogComment.model'
import { Comment } from '~/models/comment.model'
import { NotificationEventManager } from '~/patterns/observers/notification-event-manager'
import { InteractionLogService } from '~/services/interactionLog.service'

export class CommentService {
  constructor(
    private commentRepository: CommentRepository,
    private userRepository: RegisteredUserRepository,
    private movieRepository: MovieRepository,
    private blogRepository: BlogRepository,
    private notificationEventManager: NotificationEventManager,
    private interactionLogService?: InteractionLogService,
  ) {}

  async commentOnMovie({
    userId,
    movieId,
    content,
    parentCommentId,
  }: {
    userId: string
    movieId: string
    content: string
    parentCommentId: string | null
  }): Promise<MovieComment> {
    if (!content || !content.trim()) {
      throw new Error('Comment content cannot be empty')
    }

    const user = await this.userRepository.findOne(userId)
    if (!user) throw new Error('User not found')

    const movie = await this.movieRepository.findOneById(movieId)
    if (!movie) throw new Error('Movie not found')

    let parentComment: Comment | undefined = undefined
    if (parentCommentId) {
      const parent = await this.commentRepository.findMovieCommentById(parentCommentId)
      if (!parent) {
        throw new Error('Parent comment not found')
      }
      if (parent.getStatus() === 'DELETED' || parent.getStatus() === 'HIDDEN') {
        throw new Error('Cannot reply to a deleted or hidden comment')
      }
      const parentMovieId = parent.getMovie()?.getId?.() || (parent.getMovie() as any)?.id
      if (parentMovieId && parentMovieId !== movieId) {
        throw new Error('Parent comment belongs to a different movie')
      }
      // Strictly 1-level deep reply nesting: if parent has a parentComment, attach to the top-level parentComment
      parentComment = parent.getParentComment() ? parent.getParentComment() : parent
    }

    const movieComment = new MovieComment(user, content.trim(), new Date(), movie, parentComment)
    const savedComment = await this.commentRepository.saveMovieComment(movieComment)
    await this.interactionLogService?.recordSafely({
      action: 'COMMENT',
      targetType: 'MOVIE',
      targetId: movieId,
      userId,
    })
    return savedComment
  }

  async getBlogComments(blogId: string, userId: string): Promise<BlogComment[]> {
    const blog = await this.blogRepository.findById(blogId, userId)
    if (!blog) {
      throw new Error('Blog not found')
    }

    return this.commentRepository.findCommentsByBlogId(blogId)
  }

  async commentOnBlog(userId: string, blogId: string, content: string, parentCommentId?: string): Promise<BlogComment> {
    if (!content || !content.trim()) {
      throw new Error('Comment content cannot be empty')
    }

    const user = await this.userRepository.findOne(userId)
    if (!user) throw new Error('User not found')

    const blog = await this.blogRepository.findBlogById(blogId)
    if (!blog) throw new Error('Blog not found')
    if (blog.status === 'DELETED') {
      throw new Error('Cannot comment on a deleted blog')
    }

    let parentComment: Comment | undefined = undefined
    if (parentCommentId) {
      const parent = await this.commentRepository.findBlogCommentById(parentCommentId)
      if (!parent) {
        throw new Error('Parent comment not found')
      }
      if (parent.getStatus() === 'DELETED' || parent.getStatus() === 'HIDDEN') {
        throw new Error('Cannot reply to a deleted or hidden comment')
      }
      const parentBlogId = (parent as any).blog?.getId?.() || (parent as any).blog?.id
      if (parentBlogId && parentBlogId !== blogId) {
        throw new Error('Parent comment belongs to a different blog')
      }
      // Strictly 1-level deep reply nesting: if parent has a parentComment, attach to the top-level parentComment
      parentComment = parent.getParentComment() ? parent.getParentComment() : parent
    }

    const blogComment = new BlogComment(user, content.trim(), new Date(), blog, parentComment)
    const savedComment = await this.commentRepository.saveBlogComment(blogComment)
    await this.interactionLogService?.recordSafely({
      action: 'COMMENT',
      targetType: 'BLOG',
      targetId: blogId,
      userId,
    })

    // Notify observers about the comment event
    await this.notificationEventManager.notify({
      type: 'COMMENT',
      data: {
        comment: savedComment,
        blogOwner: blog.getOwner(),
      },
      timestamp: new Date(),
    })

    return savedComment
  }

  async getCommentById(id: string): Promise<Comment | null> {
    try {
      return this.commentRepository.findCommentById(id)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async deleteComment(commentId: string): Promise<void> {
    try {
      return this.commentRepository.deleteComment(commentId)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  async getMovieComments(movieId: string): Promise<MovieComment[]> {
    const movie = await this.movieRepository.findById(movieId)
    if (!movie) {
      throw new Error('Movie not found')
    }
    const listMovieComments = await this.commentRepository.findCommentsByMovieId(movieId)
    return listMovieComments || []
  }
}
