/**
 * 网关需要的全部环境变量，启动时逐项校验。
 * 校验失败一次列出所有问题，方便对照 .env 修改。
 */

export const LOG_LEVELS = ['error', 'warn', 'info', 'debug'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/**
 * 兼容前端网关（Nest）的枚举：LOG_LEVEL 是一个变量喂两个网关，
 * 用户按前端习惯写 log / verbose 不应让后端崩溃——映射到最近的等价级别。
 */
const LOG_LEVEL_ALIASES: Record<string, LogLevel> = { log: 'info', verbose: 'debug' };

/** 产物存储的两种实现，容器部署用 OSS，本地开发用目录 */
export type StorageConfig =
  | { kind: 'oss'; baseUrl: string }
  | { kind: 'local'; dir: string };

export interface GatewayConfig {
  port: number;
  /** 业务数据库（c.get('db') 注入给租户 handler 的连接池） */
  databaseUrl: string;
  /** 注册表数据库（apps 表，latest 解析与停用拦截的只读连接） */
  registryDatabaseUrl: string;
  storage: StorageConfig;
  /** handler 单次执行的超时（毫秒） */
  handlerTimeoutMs: number;
  /** 拉取产物的超时（毫秒） */
  fetchTimeoutMs: number;
  /** manifest 缓存条数上限 */
  manifestCacheMax: number;
  /** 编译后模块的缓存条数上限 */
  moduleCacheMax: number;
  /** manifest 缺失的负缓存时长（毫秒），0 表示不缓存 */
  negativeCacheTtlMs: number;
  logLevel: LogLevel;
  /** 日志落盘目录；未配置则仅 stdout（落盘关闭） */
  traceDir?: string;
  /** 落盘文件保留天数 */
  traceRetentionDays?: number;
}

/** .env 里留空的值（如 `PORT=`）当作没配置，走默认值 */
function stripBlanks(config: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(config).filter(([, v]) => String(v ?? '').trim() !== ''),
  ) as Record<string, string>;
}

function parsePositiveInt(
  problems: string[],
  name: string,
  raw: string | undefined,
  fallback: number,
): number {
  if (raw === undefined) {
    return fallback;
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) {
    problems.push(`  - ${name}: 应为不小于 1 的整数，当前是 "${raw}"`);
    return fallback;
  }
  return value;
}

/**
 * 校验环境变量。只读环境变量；.env 由启动方（main.ts 的 readEnvFile 或 node --env-file）加载。
 * 失败时抛出错误，把所有问题一次列出来。
 */
export function validateEnvironment(env: Record<string, unknown>): GatewayConfig {
  const vars = stripBlanks(env);
  const problems: string[] = [];

  // 数据库连接：BACKEND_DATABASE_URL（本地开发，指向开发业务库）优先于
  // DATABASE_URL（容器注入，指向生产业务库）。变量名与 compose 的 backend
  // 服务约定保持一致。
  const databaseUrl = vars.BACKEND_DATABASE_URL ?? vars.DATABASE_URL;
  // 注册表连接：REGISTRY_DATABASE_URL 未设置时回落到业务库（单库部署形态）
  const registryDatabaseUrl = vars.REGISTRY_DATABASE_URL ?? databaseUrl;
  if (!databaseUrl) {
    problems.push('  - DATABASE_URL: 未配置');
  }

  // 存储解析：OSS 配置了就优先生效（与主 spec 措辞一致：「配置了 OSS_BASE_URL 时
  // 经 HTTP 拉取，否则从本地目录读取；两者必配其一」），LOCAL_DEV_DIR 被忽略并提示。
  // compose 默认注入容器内路径（fixtures 卷挂载），因此设置 OSS_BASE_URL 即可一键切换。
  const hasOss = vars.OSS_BASE_URL !== undefined;
  const hasLocal = vars.LOCAL_DEV_DIR !== undefined;
  let storage: StorageConfig;
  if (hasOss) {
    if (hasLocal) {
      console.warn(
        '[config] OSS_BASE_URL 与 LOCAL_DEV_DIR 同时配置，按 OSS_BASE_URL 执行，忽略 LOCAL_DEV_DIR',
      );
    }
    storage = { kind: 'oss', baseUrl: vars.OSS_BASE_URL.replace(/\/+$/, '') };
  } else if (hasLocal) {
    storage = { kind: 'local', dir: vars.LOCAL_DEV_DIR };
  } else {
    problems.push('  - OSS_BASE_URL / LOCAL_DEV_DIR: 需要配置其中一个作为产物存储');
    storage = { kind: 'local', dir: './local-apps' };
  }

  // 日志级别：本网关枚举为 error / warn / info / debug，
  // 兼容前端网关（Nest）风格的 log / verbose（分别映射为 info / debug）。
  const rawLogLevel = vars.LOG_LEVEL;
  let logLevel: LogLevel | undefined;
  if (rawLogLevel !== undefined) {
    if ((LOG_LEVELS as readonly string[]).includes(rawLogLevel)) {
      logLevel = rawLogLevel as LogLevel;
    } else if (LOG_LEVEL_ALIASES[rawLogLevel] !== undefined) {
      logLevel = LOG_LEVEL_ALIASES[rawLogLevel];
    } else {
      problems.push(`  - LOG_LEVEL: 应为 ${LOG_LEVELS.join(' / ')} 之一，当前是 "${rawLogLevel}"`);
    }
  }
  if (logLevel === undefined) {
    logLevel = 'info';
  }

  const config: GatewayConfig = {
    port: parsePositiveInt(problems, 'PORT', vars.PORT, 3001),
    databaseUrl: databaseUrl ?? '',
    registryDatabaseUrl: registryDatabaseUrl ?? '',
    storage,
    handlerTimeoutMs: parsePositiveInt(problems, 'HANDLER_TIMEOUT_MS', vars.HANDLER_TIMEOUT_MS, 10_000),
    fetchTimeoutMs: parsePositiveInt(problems, 'FETCH_TIMEOUT_MS', vars.FETCH_TIMEOUT_MS, 10_000),
    manifestCacheMax: parsePositiveInt(problems, 'MANIFEST_CACHE_MAX', vars.MANIFEST_CACHE_MAX, 500),
    moduleCacheMax: parsePositiveInt(problems, 'MODULE_CACHE_MAX', vars.MODULE_CACHE_MAX, 1000),
    // 负缓存允许 0（关闭），单独解析
    negativeCacheTtlMs: (() => {
      const raw = vars.NEGATIVE_CACHE_TTL_MS;
      if (raw === undefined) {
        return 5000;
      }
      const value = Number.parseInt(raw, 10);
      if (!Number.isFinite(value) || value < 0) {
        problems.push(`  - NEGATIVE_CACHE_TTL_MS: 应为不小于 0 的整数，当前是 "${raw}"`);
        return 5000;
      }
      return value;
    })(),
    logLevel,
    // 日志落盘：配置 TRACE_DIR 即启用（未配置仅 stdout）；保留天数默认 30
    traceDir: vars.TRACE_DIR,
    traceRetentionDays: parsePositiveInt(problems, 'TRACE_RETENTION_DAYS', vars.TRACE_RETENTION_DAYS, 30),
  };

  if (problems.length > 0) {
    throw new Error(`环境变量校验失败，请检查 .env：\n${problems.join('\n')}`);
  }
  return config;
}
