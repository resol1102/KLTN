// import { Watchlist } from "~/models/watchlist.model";

import { RegisteredUserRepository } from '~/repositories/registeredUser.repository'
import { FollowInteractionRepository } from '~/repositories/followInteraction.repository'

export class ProfileService {
  constructor(
    private registeredUserRepository: RegisteredUserRepository,
    private followInteractionRepository: FollowInteractionRepository,
  ) {}

  // Get user basic profile information: user information + follow information
  public async getProfile(userId: string, senderId: string) {
    try {
      const user = await this.registeredUserRepository.findById(userId)

      // In case user does not exist
      if (!user) {
        return null
      }

      const [userFollowInteraction, isFollowing] = await Promise.all([
        this.followInteractionRepository.findByUserId(userId),
        this.followInteractionRepository.isFollowing(senderId, userId),
      ])
      const followerCount = userFollowInteraction.followers.length
      const followingCount = userFollowInteraction.following.length

      return {
        user,
        followersCount: followerCount,
        followingCount: followingCount,
        isOwner: userId === senderId,
        isFollowing,
      }
    } catch (error) {
      throw new Error((error as Error).message)
    }
  }
}
