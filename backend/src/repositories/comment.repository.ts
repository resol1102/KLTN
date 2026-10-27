import { DataSource, Repository } from 'typeorm'
import { MovieComment } from '~/models/movieComment.model'
import { BlogComment } from '~/models/blogComment.model'
import { Comment } from '~/models/comment.model'

export class CommentRepository {
  private commentRepo: Repository<Comment>
  private movieCommentRepo: Repository<MovieComment>
  private blogCommentRepo: Repository<BlogComment>

  constructor(dataSource: DataSource) {
    this.commentRepo = dataSource.getRepository(Comment)
    this.movieCommentRepo = dataSource.getRepository(MovieComment)
    this.blogCommentRepo = dataSource.getRepository(BlogComment)
  }

  async saveMovieComment(comment: MovieComment): Promise<any> {
    const saved = await this.movieCommentRepo.save(comment)

    // Sau khi lưu, fetch lại comment kèm các field cần thiết
    return this.movieCommentRepo
      .createQueryBuilder('comment')
      .leftJoinAndSelect('comment.user', 'user')
      .leftJoinAndSelect('comment.movie', 'movie')
      .leftJoinAndSelect('comment.parentComment', 'parentComment')
      .where('comment.id = :id', { id: saved.getId() })
      .select([
        'comment.id',
        'comment.content',
        'comment.date',
        'comment.status',
        'user.id',
        'user.fullName',
        'movie.id',
        'movie.title',
        'parentComment.id',
      ])
      .getOne()
  }

  async saveBlogComment(comment: BlogComment): Promise<BlogComment> {
    return this.blogCommentRepo.save(comment)
  }

  // Find any comment (movie or blog) by id
  async findCommentById(id: string): Promise<Comment | null> {
    return this.commentRepo.findOne({
      where: { id } as any,
      relations: ['user', 'parentComment'],
    })
  }

  // Find specifically a movie comment by id
  async findMovieCommentById(id: string): Promise<MovieComment | null> {
    return this.movieCommentRepo.findOne({
      where: { id } as any,
      relations: ['user', 'movie', 'parentComment', 'parentComment.parentComment'],
    })
  }

  // Find specifically a blog comment by id
  async findBlogCommentById(id: string): Promise<BlogComment | null> {
    return this.blogCommentRepo.findOne({
      where: { id } as any,
      relations: ['user', 'blog', 'parentComment', 'parentComment.parentComment'],
    })
  }

  // Get comments for a specific blog — excludes DELETED comments
  async findCommentsByBlogId(blogId: string): Promise<BlogComment[]> {
    return this.blogCommentRepo
      .createQueryBuilder('comment')
      .leftJoinAndSelect('comment.user', 'user')
      .leftJoinAndSelect('comment.parentComment', 'parentComment')
      .leftJoinAndSelect('comment.blog', 'blog')
      .where('comment.blog = :blogId', { blogId })
      .andWhere("comment.status != 'DELETED'")
      .orderBy('comment.date', 'ASC')
      .getMany()
  }

  async deleteComment(commentId: string): Promise<void> {
    try {
      await this.commentRepo.delete(commentId)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  // Load Movie Comments by Movie ID — excludes DELETED comments
  async findCommentsByMovieId(movieId: string): Promise<MovieComment[]> {
    return this.movieCommentRepo
      .createQueryBuilder('comment')
      .leftJoinAndSelect('comment.user', 'user')
      .leftJoinAndSelect('comment.parentComment', 'parentComment')
      .leftJoinAndSelect('comment.movie', 'movie')
      .where('comment.movie = :movieId', { movieId })
      .andWhere("comment.status != 'DELETED'")
      .orderBy('comment.date', 'ASC')
      .getMany()
  }
}
