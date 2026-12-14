import { DataSource } from 'typeorm';

/** 测试专用的数据库名，和开发用的库分开（与 frontend-gateway 同一套约定） */
export const TEST_DATABASE_NAME = 'backend_gateway_test';

/** 把连接串里的库名换掉，其它部分不变 */
export function withDatabaseName(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

/**
 * 测试库的连接串：优先用 TEST_DATABASE_URL，
 * 否则把 DATABASE_URL 的库名换成测试库名。
 * （.env 已由测试脚本里的 node --env-file-if-exists 加载）
 */
export function resolveTestDatabaseUrl(): string {
  const base = process.env.DATABASE_URL;
  if (!base) {
    throw new Error(
      '连库测试需要 PostgreSQL：请在 .env 里配置 DATABASE_URL（本地可以先执行 pnpm up:postgres）',
    );
  }
  return process.env.TEST_DATABASE_URL ?? withDatabaseName(base, TEST_DATABASE_NAME);
}

/** 测试库不存在就建一个 */
export async function ensureTestDatabase(testDatabaseUrl: string): Promise<void> {
  const admin = new DataSource({
    type: 'postgres',
    url: withDatabaseName(testDatabaseUrl, 'postgres'),
    logging: false,
  });
  await admin.initialize();
  try {
    const [row] = (await admin.query(
      'SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1) AS "exists"',
      [TEST_DATABASE_NAME],
    )) as { exists: boolean }[];
    if (!row.exists) {
      await admin.query(`CREATE DATABASE "${TEST_DATABASE_NAME}"`);
    }
  } finally {
    await admin.destroy();
  }
}

/** 清空所有表，让每个用例从干净的数据开始 */
export async function clearTables(dataSource: DataSource): Promise<void> {
  await dataSource.query('TRUNCATE TABLE "apps" CASCADE');
}
