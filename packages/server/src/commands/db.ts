import { Command } from 'commander';
import { join } from 'node:path';
import { cwd } from 'node:process';
import { existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { sql } from 'drizzle-orm';
import { loadConfig, BUILTIN_DATABASE_MIGRATIONS_DIR } from './shared/config';
import { SERVER_CONFIG_NAME } from '../common/constant';

const DRIZZLE_CONFIG_PATH = join(cwd(), SERVER_CONFIG_NAME);

/** 迁移文件目录的绝对路径 */
const MIGRATIONS_DIR = join(cwd(), BUILTIN_DATABASE_MIGRATIONS_DIR);

const npxArgs = (subcommand: string) =>
  ['drizzle-kit', subcommand, '--config', DRIZZLE_CONFIG_PATH] as const;
const runKit = (subcommand: string) => {
  execFileSync('pnpm', ['exec', ...npxArgs(subcommand)], { stdio: 'inherit', cwd: cwd() });
};

/**
 * 检查迁移文件目录是否存在且有内容
 */
function hasMigrationFiles(): boolean {
  if (!existsSync(MIGRATIONS_DIR)) {
    return false;
  }
  const entries = readdirSync(MIGRATIONS_DIR);
  return entries.some((entry) => entry.endsWith('.sql'));
}

async function ensureSchemExist() {
  const config = await loadConfig()
  const { appName, dbCredentials } = config
  const db = drizzle({
    connection: dbCredentials.url
  })

  try {
    await db.execute(sql`CREATE SCHEMA IF NOT EXISTS ${sql.identifier(appName)}`);
    console.log(`Schema "${appName}" ensured.`);
  } finally {
    await db.$client.end();
  }

}

/**
 * 使用 drizzle-orm 的编程 API 执行迁移
 */
async function runMigration() {
  const config = await loadConfig()
  const { appName, dbCredentials } = config

  if (!hasMigrationFiles()) {
    console.log('没有发现迁移文件，跳过数据库迁移。');
    return;
  }

  const db = drizzle({
    connection: dbCredentials.url
  })

  try {
    await migrate(db, {
      migrationsFolder: MIGRATIONS_DIR,
      migrationsSchema: appName,
      migrationsTable: '__drizzle_migrations',
    });
    console.log('数据库迁移执行完成。');
  } finally {
    await db.$client.end();
  }
}

async function pushSchema() {
  await ensureSchemExist()
  
  runKit('generate');
  await runMigration();
}

async function runMigrations() {
  await ensureSchemExist()

  await runMigration();
}

function generateMigration() {
  runKit('generate');
}

/**
 * 数据库管理命令
 */
export function createDbCommand() {
  const program = new Command('db')
    .description('数据库管理命令');

  program
    .command('push')
    .description('将 Schema 变更推送至数据库（生成并执行数据库迁移）')
    .action(pushSchema);

  program
    .command('migrate')
    .description('运行待执行的数据库迁移')
    .action(runMigrations);

  program
    .command('generate')
    .description('生成新的迁移文件')
    .action(generateMigration);

  program.command('studio')
    .description('启动 drizzle web stuidio 服务')
    .action(() => {
      runKit('studio');
    })

  return program;
}
