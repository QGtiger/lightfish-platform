import type { DataSourceOptions } from 'typeorm';
import { MIGRATIONS } from '../migrations';
import { AppEntity } from '../modules/routers/entities/app.entity';
import { AppVersionEntity } from '../modules/routers/entities/app-version.entity';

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
