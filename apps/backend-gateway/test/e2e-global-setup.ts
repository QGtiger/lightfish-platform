import { DataSource } from 'typeorm';
import { typeormOptions } from '@lightfish/platform-registry';
import { ensureTestDatabase, resolveTestDatabaseUrl } from './test-database';

/**
 * 测试启动时执行一次：保证测试库存在，并按共享包里的迁移建表。
 * apps 表的结构归 frontend-gateway（共享包）管，这里用同一份迁移建库，
 * 列名一变测试就会红——这正是想要的防护。
 * 迁移列表来自连接选项（typeormOptions 已带），runMigrations 的参数只有事务行为。
 */
export default async function globalSetup(): Promise<void> {
  const testDatabaseUrl = resolveTestDatabaseUrl();
  await ensureTestDatabase(testDatabaseUrl);

  const dataSource = new DataSource({
    ...typeormOptions(testDatabaseUrl),
    migrationsRun: false,
  });
  await dataSource.initialize();
  try {
    await dataSource.runMigrations();
  } finally {
    await dataSource.destroy();
  }
}
