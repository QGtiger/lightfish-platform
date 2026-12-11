import { MigrationInterface, QueryRunner } from "typeorm";

export class Init1796977214047 implements MigrationInterface {
    name = 'Init1796977214047'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "app_versions" ("id" SERIAL NOT NULL, "version" bigint NOT NULL, "ossIndexUrl" text NOT NULL, "note" text, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "appId" text NOT NULL, CONSTRAINT "PK_8d36b0dcf0c026c7aad923c80fd" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "app_versions_app_id_version_uq" ON "app_versions"  ("appId", "version") `);
        await queryRunner.query(`CREATE TABLE "apps" ("id" text NOT NULL, "domain" text, "path" text, "enabled" boolean NOT NULL DEFAULT true, "config" jsonb NOT NULL DEFAULT '{}', "headers" jsonb NOT NULL DEFAULT '{}', "currentVersion" bigint NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_c5121fda0f8268f1f7f84134e19" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "app_versions" ADD CONSTRAINT "FK_f32927a9b305829122984b8af5d" FOREIGN KEY ("appId") REFERENCES "apps"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "app_versions" DROP CONSTRAINT "FK_f32927a9b305829122984b8af5d"`);
        await queryRunner.query(`DROP TABLE "apps"`);
        await queryRunner.query(`DROP INDEX "public"."app_versions_app_id_version_uq"`);
        await queryRunner.query(`DROP TABLE "app_versions"`);
    }

}
