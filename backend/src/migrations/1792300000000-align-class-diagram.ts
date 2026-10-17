import { MigrationInterface, QueryRunner } from 'typeorm'

export class AlignClassDiagram1792300000000 implements MigrationInterface {
  name = 'AlignClassDiagram1792300000000'

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("UPDATE `registeredUsers` SET `role` = 'USER' WHERE `role` = 'REGISTERED_USER'")
    await queryRunner.query("ALTER TABLE `registeredUsers` MODIFY COLUMN `role` varchar(255) NOT NULL DEFAULT 'USER'")
    await queryRunner.query('ALTER TABLE `rates` CHANGE COLUMN `createdAt` `dateCreated` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP')
    await queryRunner.query('ALTER TABLE `rates` CHANGE COLUMN `updatedAt` `dateUpdated` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
    await queryRunner.query('ALTER TABLE `tags` CHANGE COLUMN `lastUsedAt` `lastUsedDate` datetime NULL')
    await queryRunner.query('ALTER TABLE `reports` CHANGE COLUMN `handledAt` `handledDate` datetime NULL')
    await queryRunner.query('ALTER TABLE `verification_codes` DROP FOREIGN KEY `FK_9a854eeb4598a22d554ecfe6e81`')
    await queryRunner.query('ALTER TABLE `verification_codes` DROP INDEX `IDX_95cc2fd3ee282a61ae8c7a97b2`')
    await queryRunner.query('ALTER TABLE `verification_codes` CHANGE COLUMN `expiresAt` `expiryTime` datetime NOT NULL')
    await queryRunner.query('ALTER TABLE `verification_codes` CHANGE COLUMN `used` `isUsed` tinyint NOT NULL DEFAULT 0')
    await queryRunner.query('CREATE INDEX `IDX_95cc2fd3ee282a61ae8c7a97b2` ON `verification_codes` (`userId`, `purpose`, `isUsed`)')
    await queryRunner.query('ALTER TABLE `verification_codes` ADD CONSTRAINT `FK_9a854eeb4598a22d554ecfe6e81` FOREIGN KEY (`userId`) REFERENCES `registeredUsers`(`id`) ON DELETE CASCADE')

    await queryRunner.query([
      'CREATE TABLE `follows` (',
      '  `id` varchar(36) NOT NULL,',
      '  `followerId` varchar(36) NOT NULL,',
      '  `followedId` varchar(36) NOT NULL,',
      '  `dateCreated` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,',
      '  UNIQUE INDEX `UQ_follows_follower_followed` (`followerId`, `followedId`),',
      '  INDEX `IDX_follows_followed` (`followedId`),',
      '  PRIMARY KEY (`id`)',
      ') ENGINE=InnoDB',
    ].join('\n'))
    await queryRunner.query([
      'INSERT IGNORE INTO `follows` (`id`, `followerId`, `followedId`, `dateCreated`)',
      'SELECT UUID(), pairs.followerId, pairs.followedId, CURRENT_TIMESTAMP',
      'FROM (',
      '  SELECT interaction.userId AS followerId, following.userId AS followedId',
      '  FROM following_interactions_users following',
      '  INNER JOIN follow_interactions interaction ON interaction.id = following.followInteractionId',
      '  UNION',
      '  SELECT follower.userId AS followerId, interaction.userId AS followedId',
      '  FROM followers_interactions_users follower',
      '  INNER JOIN follow_interactions interaction ON interaction.id = follower.followInteractionId',
      ') pairs',
    ].join('\n'))
    await queryRunner.query('ALTER TABLE `follows` ADD CONSTRAINT `FK_follows_follower` FOREIGN KEY (`followerId`) REFERENCES `registeredUsers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE')
    await queryRunner.query('ALTER TABLE `follows` ADD CONSTRAINT `FK_follows_followed` FOREIGN KEY (`followedId`) REFERENCES `registeredUsers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE')

    await queryRunner.query([
      'CREATE TABLE `watchlist_items` (',
      '  `watchlistId` varchar(36) NOT NULL,',
      '  `movieId` varchar(36) NOT NULL,',
      '  `dateAdded` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,',
      '  INDEX `IDX_watchlist_items_movie` (`movieId`),',
      '  PRIMARY KEY (`watchlistId`, `movieId`)',
      ') ENGINE=InnoDB',
    ].join('\n'))
    await queryRunner.query('INSERT IGNORE INTO `watchlist_items` (`watchlistId`, `movieId`, `dateAdded`) SELECT `watchlistId`, `movieId`, CURRENT_TIMESTAMP FROM `watchlists_movies`')
    await queryRunner.query('ALTER TABLE `watchlist_items` ADD CONSTRAINT `FK_watchlist_items_watchlist` FOREIGN KEY (`watchlistId`) REFERENCES `watchlists`(`id`) ON DELETE CASCADE ON UPDATE CASCADE')
    await queryRunner.query('ALTER TABLE `watchlist_items` ADD CONSTRAINT `FK_watchlist_items_movie` FOREIGN KEY (`movieId`) REFERENCES `movies`(`id`) ON DELETE CASCADE ON UPDATE CASCADE')
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('INSERT IGNORE INTO `watchlists_movies` (`watchlistId`, `movieId`) SELECT `watchlistId`, `movieId` FROM `watchlist_items`')
    await queryRunner.query([
      'INSERT IGNORE INTO `follow_interactions` (`id`, `userId`)',
      'SELECT UUID(), users.id FROM registeredUsers users',
      'INNER JOIN (SELECT followerId AS id FROM follows UNION SELECT followedId AS id FROM follows) ids ON ids.id = users.id',
    ].join('\n'))
    await queryRunner.query([
      'INSERT IGNORE INTO `following_interactions_users` (`followInteractionId`, `userId`)',
      'SELECT followerInteraction.id, follows.followedId FROM follows',
      'INNER JOIN follow_interactions followerInteraction ON followerInteraction.userId = follows.followerId',
    ].join('\n'))
    await queryRunner.query([
      'INSERT IGNORE INTO `followers_interactions_users` (`followInteractionId`, `userId`)',
      'SELECT followedInteraction.id, follows.followerId FROM follows',
      'INNER JOIN follow_interactions followedInteraction ON followedInteraction.userId = follows.followedId',
    ].join('\n'))
    await queryRunner.query('DROP TABLE `watchlist_items`')
    await queryRunner.query('DROP TABLE `follows`')

    await queryRunner.query("UPDATE `registeredUsers` SET `role` = 'REGISTERED_USER' WHERE `role` = 'USER'")
    await queryRunner.query("ALTER TABLE `registeredUsers` MODIFY COLUMN `role` varchar(255) NOT NULL DEFAULT 'REGISTERED_USER'")
    await queryRunner.query('ALTER TABLE `verification_codes` DROP FOREIGN KEY `FK_9a854eeb4598a22d554ecfe6e81`')
    await queryRunner.query('ALTER TABLE `verification_codes` DROP INDEX `IDX_95cc2fd3ee282a61ae8c7a97b2`')
    await queryRunner.query('ALTER TABLE `verification_codes` CHANGE COLUMN `isUsed` `used` tinyint NOT NULL DEFAULT 0')
    await queryRunner.query('ALTER TABLE `verification_codes` CHANGE COLUMN `expiryTime` `expiresAt` datetime NOT NULL')
    await queryRunner.query('CREATE INDEX `IDX_95cc2fd3ee282a61ae8c7a97b2` ON `verification_codes` (`userId`, `purpose`, `used`)')
    await queryRunner.query('ALTER TABLE `verification_codes` ADD CONSTRAINT `FK_9a854eeb4598a22d554ecfe6e81` FOREIGN KEY (`userId`) REFERENCES `registeredUsers`(`id`) ON DELETE CASCADE')
    await queryRunner.query('ALTER TABLE `reports` CHANGE COLUMN `handledDate` `handledAt` datetime NULL')
    await queryRunner.query('ALTER TABLE `tags` CHANGE COLUMN `lastUsedDate` `lastUsedAt` datetime NULL')
    await queryRunner.query('ALTER TABLE `rates` CHANGE COLUMN `dateUpdated` `updatedAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
    await queryRunner.query('ALTER TABLE `rates` CHANGE COLUMN `dateCreated` `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP')
  }
}
