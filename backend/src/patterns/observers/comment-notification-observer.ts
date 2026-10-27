import { NotificationObserver } from './notification-observer.interface'
import { NotificationEvent } from './notification-event.interface'
import { NotificationRepository } from '~/repositories/notification.repository'
import { CommentNotification } from '~/models/commentNotification.model'

export class CommentNotificationObserver implements NotificationObserver {
  constructor(private notificationRepository: NotificationRepository) {}

  async update(event: NotificationEvent): Promise<void> {
    if (event.type !== 'COMMENT') return

    const { comment, blogOwner, parentCommentOwner } = event.data
    const commenterId = comment.getUser().getId()

    // 1. If this is a reply to another comment
    if (parentCommentOwner) {
      const parentOwnerId = parentCommentOwner.getId()
      // Send notification to the author of the parent comment (if not replying to self)
      if (parentOwnerId !== commenterId) {
        const replyNotification = new CommentNotification(comment, parentCommentOwner)
        replyNotification.setStatus('UNREAD')
        replyNotification.setTime(event.timestamp)
        await this.notificationRepository.save(replyNotification)
      }

      // Also notify blog owner if blog owner is someone else (not the commenter and not the parent comment author)
      if (blogOwner && blogOwner.getId() !== commenterId && blogOwner.getId() !== parentOwnerId) {
        const blogOwnerNotification = new CommentNotification(comment, blogOwner)
        blogOwnerNotification.setStatus('UNREAD')
        blogOwnerNotification.setTime(event.timestamp)
        await this.notificationRepository.save(blogOwnerNotification)
      }
      return
    }

    // 2. Standard top-level comment on blog
    if (blogOwner && blogOwner.getId() !== commenterId) {
      const commentNotification = new CommentNotification(comment, blogOwner)
      commentNotification.setStatus('UNREAD')
      commentNotification.setTime(event.timestamp)
      await this.notificationRepository.save(commentNotification)
    }
  }
}
