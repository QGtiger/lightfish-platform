import { join } from 'node:path';
import { cwd } from 'node:process';
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { Config, XybotServerConfig } from './types';
import { SERVER_CONFIG_NAME } from '../../common/constant';

/** Drizzle schema 目录（相对项目根），由工具链固定 */
export const BUILTIN_DATABASE_SCHEMA_DIR = './server/schema';
/** 迁移输出目录（相对项目根），由工具链固定 */
export const BUILTIN_DATABASE_MIGRATIONS_DIR = './server/migrations';

/**
 * 默认配置
 */
const DEFAULT_CONFIG: Config = {
  apiDir: './server/router',
  appName: 'myapp',
};

/**
 * 解析数据库连接串：配置文件显式声明 > 环境变量 DATABASE_URL > 报错。
 * 没有任何默认地址——历史版本曾在此内嵌连接串并随 npm 发布（凭据泄漏），此契约禁止回归。
 */
export function resolveDatabaseUrl(config: Config): string {
  if (config.databaseUrl) {
    return config.databaseUrl;
  }
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }
  throw new Error(
    '数据库连接未配置：请在 lightfish-server.config.js 的 databaseUrl 字段或 .env 的 DATABASE_URL 中设置'
  );
}

/**
 * 定义配置对象的辅助函数，提供类型检查与默认值合并
 * @param config 配置对象（可部分）
 * @returns 合并后的完整配置对象
 */
export function defineConfig(config: Partial<Config>): XybotServerConfig {
  const xybotServerConfig = {
    ...DEFAULT_CONFIG,
    ...config,
  }
  return {
    ...xybotServerConfig,

    out: BUILTIN_DATABASE_MIGRATIONS_DIR,
    schema: `${BUILTIN_DATABASE_SCHEMA_DIR}/index.ts`,
    dialect: 'postgresql',
    dbCredentials: {
      url: resolveDatabaseUrl(xybotServerConfig),
    },
    schemaFilter: [xybotServerConfig.appName as string]
  }
}

/**
 * 加载 lightfish-server 配置文件
 * @returns 配置对象，如果配置文件不存在或加载失败则返回默认配置
 */
export async function loadConfig(): Promise<XybotServerConfig> {
  const configPath = join(cwd(), SERVER_CONFIG_NAME);
  
  // 配置文件不存在时返回默认配置
  if (!existsSync(configPath)) {
    throw new Error(`Configuration file not found: ${configPath}`);
  }

  try {
    // 使用带版本参数的 URL 导入以避免缓存
    const fileUrl = pathToFileURL(configPath);
    fileUrl.searchParams.set('v', String(Date.now()));
    const module = await import(fileUrl.href);
    const config = module.default || module;
    
    // 使用 defineConfig 合并配置（包含默认值）
    return defineConfig(config) as any;
  } catch (err) {
    console.error('Failed to load configuration:', err);
    throw new Error(`Failed to load configuration: ${err}`);
  }
}
