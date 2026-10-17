import { RegisteredUser } from '~/models/registeredUser.model'
import { FollowInteractionRepository } from '~/repositories/followInteraction.repository'
import { RegisteredUserRepository } from '~/repositories/registeredUser.repository'
import { NotificationEventManager } from '~/patterns/observers/notification-event-manager'

export class FollowInteractionService {
  constructor(
    private followInteractionRepository: FollowInteractionRepository,
    private userRepository: RegisteredUserRepository,
    private notificationEventManager: NotificationEventManager,
  ) {}

  public async getUserFollowInteraction(userId: string) {
    try {
      return await this.followInteractionRepository.findByUserId(userId)
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  public async getUserFollowers(userId: string): Promise<RegisteredUser[]> {
    try {
      const { followers } = await this.followInteractionRepository.findByUserId(userId)
      return followers
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  public async getUserFollowings(userId: string): Promise<RegisteredUser[]> {
    try {
      const { following } = await this.followInteractionRepository.findByUserId(userId)
      return following
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  public async followUser(followerId: string, targetUserId: string): Promise<void> {
    try {
      const follower = await this.userRepository.findById(followerId)
      const targetUser = await this.userRepository.findById(targetUserId)

      if (!follower) {
        throw new Error('Follower user not found')
      }

      if (!targetUser) {
        throw new Error('Target user not found')
      }

      if (followerId === targetUserId) {
        throw new Error('Users cannot follow themselves')
      }

      if (await this.followInteractionRepository.isFollowing(followerId, targetUserId)) {
        throw new Error('Already following this user')
      }
      await this.followInteractionRepository.addFollow(follower, targetUser)

      // Notify observers about the follow event
      await this.notificationEventManager.notify({
        type: 'FOLLOW',
        data: {
          follower: follower,
          targetUser: targetUser,
        },
        timestamp: new Date(),
      })

      return
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }

  public async unfollowUser(followerId: string, targetUserId: string): Promise<void> {
    try {
      const follower = await this.userRepository.findById(followerId)
      const targetUser = await this.userRepository.findById(targetUserId)

      if (!follower) {
        throw new Error('Follower user not found')
      }

      if (!targetUser) {
        throw new Error('Target user not found')
      }

      const removed = await this.followInteractionRepository.removeFollow(followerId, targetUserId)
      if (!removed) {
        throw new Error('Not following this user')
      }

      return
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }
}
