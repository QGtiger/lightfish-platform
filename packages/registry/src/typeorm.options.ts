import type { DataSourceOptions } from 'typeorm';
import { AppEntity } from './entities/app.entity';
import { AppVersionEntity } from './entities/app-version.entity';
import { MIGRATIONS } from './migrations';

/**
 * TypeORM 的连接选项。Nest 模块和命令行（生成迁移）共用这一份，避免两边不一致。
 */
export function typeormOptions(databaseUrl: string): DataSourceOptions {
  if (!databaseUrl) {
    throw new Error('未配置 DATABASE_URL');
  }
  return {
    type: 'postgres',
    url: databaseUrl,
    entities: [AppEntity, AppVersionEntity],
    migrations: MIGRATIONS,
    migrationsTableName: 'typeorm_migrations',
    // 启动时自动执行还没跑过的迁移
    migrationsRun: true,
    logging: false,
  };
}
