import { MigrationInterface, QueryRunner } from 'typeorm'

export class AdminChatConfirmations1792200000000 implements MigrationInterface {
  name = 'AdminChatConfirmations1792200000000'

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE \`admin_chat_confirmations\` (
      \`id\` varchar(36) NOT NULL,
      \`action\` json NOT NULL,
      \`preview\` json NOT NULL,
      \`expiresAt\` datetime NOT NULL,
      \`confirmedAt\` datetime NULL,
      \`createdAt\` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`requestedById\` varchar(36) NOT NULL,
      INDEX \`IDX_admin_chat_confirmation_requester_expiry\` (\`requestedById\`, \`expiresAt\`),
      PRIMARY KEY (\`id\`)
    ) ENGINE=InnoDB`)
    await queryRunner.query(
      'ALTER TABLE `admin_chat_confirmations` ADD CONSTRAINT `FK_admin_chat_confirmation_requester` FOREIGN KEY (`requestedById`) REFERENCES `registeredUsers`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION',
    )
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `admin_chat_confirmations` DROP FOREIGN KEY `FK_admin_chat_confirmation_requester`',
    )
    await queryRunner.query('DROP TABLE `admin_chat_confirmations`')
  }
}
