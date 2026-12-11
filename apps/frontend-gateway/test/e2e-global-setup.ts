import { ensureTestDatabase, resolveTestDatabaseUrl } from './test-database';

/** 测试启动时执行一次：保证测试库存在 */
export default async function globalSetup(): Promise<void> {
  await ensureTestDatabase(resolveTestDatabaseUrl());
}
