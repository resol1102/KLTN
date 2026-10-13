import { MigrationInterface, QueryRunner } from 'typeorm'

export class TrendingTopics1791780000000 implements MigrationInterface {
  name = 'TrendingTopics1791780000000'

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("CREATE TABLE blog_embeddings (id varchar(36) NOT NULL, blogId varchar(36) NOT NULL, contentHash char(64) NOT NULL, provider varchar(32) NOT NULL, model varchar(100) NOT NULL, dimensions int NOT NULL, vector json NOT NULL, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE INDEX UQ_blog_embedding_cache (blogId, contentHash, provider, model), INDEX IDX_blog_embedding_hash (contentHash), PRIMARY KEY (id)) ENGINE=InnoDB")
    await queryRunner.query('ALTER TABLE `blog_embeddings` ADD CONSTRAINT `FK_blog_embedding_blog` FOREIGN KEY (`blogId`) REFERENCES `blogs`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION')

    await queryRunner.query("CREATE TABLE trending_topic_runs (id varchar(36) NOT NULL, windowStart datetime NOT NULL, windowEnd datetime NOT NULL, provider varchar(32) NOT NULL, model varchar(100) NOT NULL, status varchar(16) NOT NULL, error text NULL, startedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, completedAt datetime NULL, INDEX IDX_topic_run_status_started (status, startedAt), PRIMARY KEY (id)) ENGINE=InnoDB")

    await queryRunner.query("CREATE TABLE trending_topics (id varchar(36) NOT NULL, runId varchar(36) NOT NULL, label varchar(255) NOT NULL, score float NOT NULL, scoreBreakdown json NOT NULL, representativeBlogId varchar(36) NULL, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX IDX_trending_topics_run_score (runId, score), PRIMARY KEY (id)) ENGINE=InnoDB")
    await queryRunner.query('ALTER TABLE `trending_topics` ADD CONSTRAINT `FK_trending_topic_run` FOREIGN KEY (`runId`) REFERENCES `trending_topic_runs`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION')
    await queryRunner.query('ALTER TABLE `trending_topics` ADD CONSTRAINT `FK_trending_topic_representative_blog` FOREIGN KEY (`representativeBlogId`) REFERENCES `blogs`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION')

    await queryRunner.query("CREATE TABLE trending_topic_blogs (topicId varchar(36) NOT NULL, blogId varchar(36) NOT NULL, position int NOT NULL, blogScore float NOT NULL, isRepresentative tinyint NOT NULL DEFAULT 0, INDEX IDX_trending_topic_blog_blog (blogId), PRIMARY KEY (topicId, blogId)) ENGINE=InnoDB")
    await queryRunner.query('ALTER TABLE `trending_topic_blogs` ADD CONSTRAINT `FK_trending_topic_blogs_topic` FOREIGN KEY (`topicId`) REFERENCES `trending_topics`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION')
    await queryRunner.query('ALTER TABLE `trending_topic_blogs` ADD CONSTRAINT `FK_trending_topic_blogs_blog` FOREIGN KEY (`blogId`) REFERENCES `blogs`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION')
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `trending_topic_blogs` DROP FOREIGN KEY `FK_trending_topic_blogs_blog`')
    await queryRunner.query('ALTER TABLE `trending_topic_blogs` DROP FOREIGN KEY `FK_trending_topic_blogs_topic`')
    await queryRunner.query('DROP TABLE `trending_topic_blogs`')
    await queryRunner.query('ALTER TABLE `trending_topics` DROP FOREIGN KEY `FK_trending_topic_representative_blog`')
    await queryRunner.query('ALTER TABLE `trending_topics` DROP FOREIGN KEY `FK_trending_topic_run`')
    await queryRunner.query('DROP TABLE `trending_topics`')
    await queryRunner.query('DROP TABLE `trending_topic_runs`')
    await queryRunner.query('ALTER TABLE `blog_embeddings` DROP FOREIGN KEY `FK_blog_embedding_blog`')
    await queryRunner.query('DROP TABLE `blog_embeddings`')
  }
}
