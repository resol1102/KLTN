import { MigrationInterface, QueryRunner } from 'typeorm'

export class SearchHistory1791450000000 implements MigrationInterface {
  name = 'SearchHistory1791450000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE \`search_history\` (
      \`id\` varchar(36) NOT NULL,
      \`query\` varchar(120) NOT NULL,
      \`userId\` varchar(36) NULL,
      \`createdAt\` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX \`IDX_search_history_user_created\` (\`userId\`, \`createdAt\`),
      INDEX \`IDX_search_history_created\` (\`createdAt\`),
      PRIMARY KEY (\`id\`)
    ) ENGINE=InnoDB`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE `search_history`')
  }
}
