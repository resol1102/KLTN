import { MigrationInterface, QueryRunner } from 'typeorm'

export class BlogModerationHistory1791900000000 implements MigrationInterface {
  name = 'BlogModerationHistory1791900000000'

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `blogs` ADD `moderatedById` varchar(36) NULL')
    await queryRunner.query(
      'ALTER TABLE `blogs` ADD CONSTRAINT `FK_blogs_moderated_by` FOREIGN KEY (`moderatedById`) REFERENCES `registeredUsers`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION',
    )
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `blogs` DROP FOREIGN KEY `FK_blogs_moderated_by`')
    await queryRunner.query('ALTER TABLE `blogs` DROP COLUMN `moderatedById`')
  }
}
