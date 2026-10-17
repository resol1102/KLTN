import { MigrationInterface, QueryRunner } from 'typeorm'

export class CleanupLegacyTables1792400000000 implements MigrationInterface {
  name = 'CleanupLegacyTables1792400000000'

  async up(queryRunner: QueryRunner): Promise<void> {
    // Drop legacy join tables from old follow_interactions design
    await queryRunner.query('DROP TABLE IF EXISTS `followers_interactions_users`')
    await queryRunner.query('DROP TABLE IF EXISTS `following_interactions_users`')
    await queryRunner.query('DROP TABLE IF EXISTS `follow_interactions`')

    // Drop legacy join table from old watchlist many-to-many design
    await queryRunner.query('DROP TABLE IF EXISTS `watchlists_movies`')
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Restore watchlists_movies
    await queryRunner.query([
      'CREATE TABLE `watchlists_movies` (',
      '  `watchlistsId` varchar(36) NOT NULL,',
      '  `moviesId` varchar(36) NOT NULL,',
      '  INDEX `IDX_watchlists_movies_movie` (`moviesId`),',
      '  PRIMARY KEY (`watchlistsId`, `moviesId`)',
      ') ENGINE=InnoDB',
    ].join('\n'))
    await queryRunner.query('INSERT IGNORE INTO `watchlists_movies` (`watchlistsId`, `moviesId`) SELECT `watchlistId`, `movieId` FROM `watchlist_items`')

    // Restore follow_interactions
    await queryRunner.query([
      'CREATE TABLE `follow_interactions` (',
      '  `id` varchar(36) NOT NULL,',
      '  `userId` varchar(36) NOT NULL,',
      '  UNIQUE INDEX `REL_follow_interactions_user` (`userId`),',
      '  PRIMARY KEY (`id`)',
      ') ENGINE=InnoDB',
    ].join('\n'))
    await queryRunner.query([
      'CREATE TABLE `followers_interactions_users` (',
      '  `followInteractionId` varchar(36) NOT NULL,',
      '  `userId` varchar(36) NOT NULL,',
      '  PRIMARY KEY (`followInteractionId`, `userId`)',
      ') ENGINE=InnoDB',
    ].join('\n'))
    await queryRunner.query([
      'CREATE TABLE `following_interactions_users` (',
      '  `followInteractionId` varchar(36) NOT NULL,',
      '  `userId` varchar(36) NOT NULL,',
      '  PRIMARY KEY (`followInteractionId`, `userId`)',
      ') ENGINE=InnoDB',
    ].join('\n'))

    // Re-populate from follows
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
  }
}
