import { MigrationInterface, QueryRunner } from "typeorm";

export class SrsAlignment1791363485736 implements MigrationInterface {
    name = 'SrsAlignment1791363485736'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE \`verification_codes\` (\`id\` varchar(36) NOT NULL, \`purpose\` varchar(16) NOT NULL, \`code\` varchar(10) NOT NULL, \`expiresAt\` datetime NOT NULL, \`used\` tinyint NOT NULL DEFAULT 0, \`userId\` varchar(36) NOT NULL, INDEX \`IDX_95cc2fd3ee282a61ae8c7a97b2\` (\`userId\`, \`purpose\`, \`used\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`CREATE TABLE \`interaction_logs\` (\`id\` varchar(36) NOT NULL, \`sessionId\` varchar(128) NULL, \`action\` varchar(24) NOT NULL, \`targetType\` varchar(24) NOT NULL, \`targetId\` varchar(64) NOT NULL, \`createdAt\` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, \`userId\` varchar(36) NULL, INDEX \`IDX_2822edd3f25d7853e4b7464ea7\` (\`targetType\`, \`targetId\`, \`createdAt\`), INDEX \`IDX_728cb47a647ae074b0ed5bdd5f\` (\`action\`, \`createdAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`CREATE TABLE \`admin_action_logs\` (\`id\` varchar(36) NOT NULL, \`action\` varchar(100) NOT NULL, \`affectedItems\` json NOT NULL, \`createdAt\` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, \`adminId\` varchar(36) NOT NULL, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`CREATE TABLE \`chat_sessions\` (\`id\` varchar(36) NOT NULL, \`type\` enum ('USER', 'ADMIN') NOT NULL, \`messages\` json NOT NULL, \`ownerId\` varchar(36) NOT NULL, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` ADD \`status\` varchar(32) NOT NULL DEFAULT 'ACTIVE'`);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` ADD \`phoneNumber\` varchar(20) NULL`);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` ADD \`avatar\` text NULL`);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` ADD \`twoFactorEnabled\` tinyint NOT NULL DEFAULT 0`);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` ADD \`failedLoginCount\` int NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` ADD \`lockedUntil\` datetime NULL`);
        await queryRunner.query(`ALTER TABLE \`movies\` ADD \`trailerTranscript\` longtext NULL`);
        await queryRunner.query(`ALTER TABLE \`reports\` ADD \`status\` enum ('PENDING', 'RESOLVED') NOT NULL DEFAULT 'PENDING'`);
        await queryRunner.query(`ALTER TABLE \`reports\` ADD \`deletionReason\` text NULL`);
        await queryRunner.query(`ALTER TABLE \`reports\` ADD \`handledAt\` datetime NULL`);
        await queryRunner.query(`ALTER TABLE \`reports\` ADD \`handledById\` varchar(36) NULL`);
        await queryRunner.query(`ALTER TABLE \`tags\` ADD \`usageCount\` int UNSIGNED NOT NULL DEFAULT '0'`);
        await queryRunner.query(`ALTER TABLE \`tags\` ADD \`lastUsedAt\` datetime NULL`);
        await queryRunner.query(`ALTER TABLE \`rates\` ADD \`createdAt\` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP`);
        await queryRunner.query(`ALTER TABLE \`rates\` ADD \`updatedAt\` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`);
        await queryRunner.query(`ALTER TABLE \`comments\` ADD \`status\` varchar(16) NOT NULL DEFAULT 'VISIBLE'`);
        await queryRunner.query(`ALTER TABLE \`blog_media\` ADD \`type\` varchar(16) NOT NULL DEFAULT 'IMAGE'`);
        await queryRunner.query(`ALTER TABLE \`blogs\` ADD \`dateUpdated\` datetime NULL`);
        await queryRunner.query(`ALTER TABLE \`blogs\` ADD \`status\` varchar(24) NOT NULL DEFAULT 'PUBLISHED'`);
        await queryRunner.query(`ALTER TABLE \`blogs\` ADD \`moderationStatus\` varchar(24) NOT NULL DEFAULT 'PENDING'`);
        await queryRunner.query(`ALTER TABLE \`blogs\` ADD \`moderationLabel\` varchar(64) NULL`);
        await queryRunner.query(`ALTER TABLE \`blogs\` ADD \`moderationScore\` float NULL`);
        await queryRunner.query(`ALTER TABLE \`blogs\` ADD \`moderationReason\` text NULL`);
        await queryRunner.query(`ALTER TABLE \`blogs\` ADD \`moderatedAt\` datetime NULL`);
        await queryRunner.query(`DELETE duplicate_link FROM \`movies_genres\` duplicate_link
            INNER JOIN \`genres\` duplicate_genre ON duplicate_genre.id = duplicate_link.genreId
            INNER JOIN (SELECT name, MIN(id) AS keepId FROM \`genres\` GROUP BY name) canonical
                ON canonical.name = duplicate_genre.name AND duplicate_genre.id <> canonical.keepId
            INNER JOIN \`movies_genres\` existing_link
                ON existing_link.movieId = duplicate_link.movieId AND existing_link.genreId = canonical.keepId`);
        await queryRunner.query(`UPDATE \`movies_genres\` link
            INNER JOIN \`genres\` duplicate_genre ON duplicate_genre.id = link.genreId
            INNER JOIN (SELECT name, MIN(id) AS keepId FROM \`genres\` GROUP BY name) canonical
                ON canonical.name = duplicate_genre.name AND duplicate_genre.id <> canonical.keepId
            SET link.genreId = canonical.keepId`);
        await queryRunner.query(`DELETE duplicate_genre FROM \`genres\` duplicate_genre
            INNER JOIN (SELECT name, MIN(id) AS keepId FROM \`genres\` GROUP BY name) canonical
                ON canonical.name = duplicate_genre.name AND duplicate_genre.id <> canonical.keepId`);
        await queryRunner.query(`ALTER TABLE \`genres\` ADD UNIQUE INDEX \`IDX_f105f8230a83b86a346427de94\` (\`name\`)`);
        await queryRunner.query(`ALTER TABLE \`verification_codes\` ADD CONSTRAINT \`FK_9a854eeb4598a22d554ecfe6e81\` FOREIGN KEY (\`userId\`) REFERENCES \`registeredUsers\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE \`reports\` ADD CONSTRAINT \`FK_e4277cfdfa69516ea435274bc0b\` FOREIGN KEY (\`handledById\`) REFERENCES \`registeredUsers\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE \`interaction_logs\` ADD CONSTRAINT \`FK_c3b50fa51dbee0a2b8826f2a927\` FOREIGN KEY (\`userId\`) REFERENCES \`registeredUsers\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE \`admin_action_logs\` ADD CONSTRAINT \`FK_0657912c965ab7658e3c1f388c4\` FOREIGN KEY (\`adminId\`) REFERENCES \`registeredUsers\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE \`chat_sessions\` ADD CONSTRAINT \`FK_a38830530ba18aca17a9a959288\` FOREIGN KEY (\`ownerId\`) REFERENCES \`registeredUsers\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE \`chat_sessions\` DROP FOREIGN KEY \`FK_a38830530ba18aca17a9a959288\``);
        await queryRunner.query(`ALTER TABLE \`admin_action_logs\` DROP FOREIGN KEY \`FK_0657912c965ab7658e3c1f388c4\``);
        await queryRunner.query(`ALTER TABLE \`interaction_logs\` DROP FOREIGN KEY \`FK_c3b50fa51dbee0a2b8826f2a927\``);
        await queryRunner.query(`ALTER TABLE \`reports\` DROP FOREIGN KEY \`FK_e4277cfdfa69516ea435274bc0b\``);
        await queryRunner.query(`ALTER TABLE \`verification_codes\` DROP FOREIGN KEY \`FK_9a854eeb4598a22d554ecfe6e81\``);
        await queryRunner.query(`ALTER TABLE \`genres\` DROP INDEX \`IDX_f105f8230a83b86a346427de94\``);
        await queryRunner.query(`ALTER TABLE \`blogs\` DROP COLUMN \`moderatedAt\``);
        await queryRunner.query(`ALTER TABLE \`blogs\` DROP COLUMN \`moderationReason\``);
        await queryRunner.query(`ALTER TABLE \`blogs\` DROP COLUMN \`moderationScore\``);
        await queryRunner.query(`ALTER TABLE \`blogs\` DROP COLUMN \`moderationLabel\``);
        await queryRunner.query(`ALTER TABLE \`blogs\` DROP COLUMN \`moderationStatus\``);
        await queryRunner.query(`ALTER TABLE \`blogs\` DROP COLUMN \`status\``);
        await queryRunner.query(`ALTER TABLE \`blogs\` DROP COLUMN \`dateUpdated\``);
        await queryRunner.query(`ALTER TABLE \`blog_media\` DROP COLUMN \`type\``);
        await queryRunner.query(`ALTER TABLE \`comments\` DROP COLUMN \`status\``);
        await queryRunner.query(`ALTER TABLE \`rates\` DROP COLUMN \`updatedAt\``);
        await queryRunner.query(`ALTER TABLE \`rates\` DROP COLUMN \`createdAt\``);
        await queryRunner.query(`ALTER TABLE \`tags\` DROP COLUMN \`lastUsedAt\``);
        await queryRunner.query(`ALTER TABLE \`tags\` DROP COLUMN \`usageCount\``);
        await queryRunner.query(`ALTER TABLE \`reports\` DROP COLUMN \`handledById\``);
        await queryRunner.query(`ALTER TABLE \`reports\` DROP COLUMN \`handledAt\``);
        await queryRunner.query(`ALTER TABLE \`reports\` DROP COLUMN \`deletionReason\``);
        await queryRunner.query(`ALTER TABLE \`reports\` DROP COLUMN \`status\``);
        await queryRunner.query(`ALTER TABLE \`movies\` DROP COLUMN \`trailerTranscript\``);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` DROP COLUMN \`lockedUntil\``);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` DROP COLUMN \`failedLoginCount\``);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` DROP COLUMN \`twoFactorEnabled\``);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` DROP COLUMN \`avatar\``);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` DROP COLUMN \`phoneNumber\``);
        await queryRunner.query(`ALTER TABLE \`registeredUsers\` DROP COLUMN \`status\``);
        await queryRunner.query(`DROP TABLE \`chat_sessions\``);
        await queryRunner.query(`DROP TABLE \`admin_action_logs\``);
        await queryRunner.query(`DROP INDEX \`IDX_728cb47a647ae074b0ed5bdd5f\` ON \`interaction_logs\``);
        await queryRunner.query(`DROP INDEX \`IDX_2822edd3f25d7853e4b7464ea7\` ON \`interaction_logs\``);
        await queryRunner.query(`DROP TABLE \`interaction_logs\``);
        await queryRunner.query(`DROP INDEX \`IDX_95cc2fd3ee282a61ae8c7a97b2\` ON \`verification_codes\``);
        await queryRunner.query(`DROP TABLE \`verification_codes\``);
    }

}
