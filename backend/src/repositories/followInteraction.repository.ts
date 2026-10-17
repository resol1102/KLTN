import { DataSource, Repository } from 'typeorm'
import { Follow } from '~/models/follow.model'
import { RegisteredUser } from '~/models/registeredUser.model'

export class FollowInteractionRepository {
  private readonly repository: Repository<Follow>

  constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(Follow)
  }

  async findByUserId(userId: string) {
    const [followers, following] = await Promise.all([
      this.repository
        .createQueryBuilder('follow')
        .innerJoinAndSelect('follow.follower', 'user')
        .where('follow.followedId = :userId', { userId })
        .getMany()
        .then((rows) => rows.map((row) => row.follower)),
      this.repository
        .createQueryBuilder('follow')
        .innerJoinAndSelect('follow.followed', 'user')
        .where('follow.followerId = :userId', { userId })
        .getMany()
        .then((rows) => rows.map((row) => row.followed)),
    ])
    return { followers, following }
  }

  async addFollow(follower: RegisteredUser, followed: RegisteredUser) {
    const follow = new Follow(follower, followed)
    await this.repository.save(follow)
  }

  async removeFollow(followerId: string, followedId: string) {
    const result = await this.repository
      .createQueryBuilder()
      .delete()
      .from(Follow)
      .where('followerId = :followerId', { followerId })
      .andWhere('followedId = :followedId', { followedId })
      .execute()
    return (result.affected ?? 0) > 0
  }

  async isFollowing(followerId: string, followedId: string) {
    const count = await this.repository
      .createQueryBuilder('follow')
      .where('follow.followerId = :followerId', { followerId })
      .andWhere('follow.followedId = :followedId', { followedId })
      .getCount()
    return count > 0
  }
}
