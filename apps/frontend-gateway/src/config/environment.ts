import { plainToInstance } from 'class-transformer';
import { IsEnum, IsInt, IsNotEmpty, IsString, Min, validateSync } from 'class-validator';

export const LOG_LEVELS = ['error', 'warn', 'log', 'verbose', 'debug'] as const;
export type LogLevelName = (typeof LOG_LEVELS)[number];

/**
 * 网关需要的全部环境变量，启动时逐项校验。
 * 声明时带初始值的是可选项，没带初始值的是必填项。
 * 每个属性都要显式写类型：自动转换靠它判断类型，而 TypeScript 6
 * 不会为省略类型的属性记录类型信息。
 */
export class Environment {
  /** 监听端口 */
  @IsInt()
  @Min(1)
  PORT: number = 3000;

  /** 应用接入配置所在的 PostgreSQL 连接串 */
  @IsString()
  @IsNotEmpty()
  DATABASE_URL: string;

  /** 管理接口令牌，请求头 Authorization: Bearer <token> */
  @IsString()
  @IsNotEmpty()
  ADMIN_TOKEN: string;

  /** index.html 的缓存条数上限，0 表示不缓存 */
  @IsInt()
  @Min(0)
  HTML_CACHE_MAX: number = 200;

  /** 页面注入的 SERVER_API 兜底值：app 的 config 没配 SERVER_API 时使用，显式配置可覆盖 */
  @IsString()
  SERVER_API: string = 'https://api.lightfish.top';

  /** 拉取 index.html 的超时（毫秒） */
  @IsInt()
  @Min(1)
  FETCH_TIMEOUT_MS: number = 10_000;

  /** 日志级别，到这一级为止的日志都会输出 */
  @IsEnum(LOG_LEVELS)
  LOG_LEVEL: LogLevelName = 'log';
}

/** .env 里留空的值（如 `PORT=`、`PORT=   `）当作没配置，走默认值 */
function stripBlanks(config: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(config).filter(([, value]) => String(value).trim() !== ''),
  );
}

/**
 * 校验环境变量。失败时把所有问题一次列出来，方便对照 .env 修改。
 * 供 @nestjs/config 的 validate 使用，校验后的对象就是 ConfigService 读到的值。
 * 只读环境变量；.env 由启动它的工具负责加载。
 */
export function validateEnvironment(config: Record<string, unknown>): Environment {
  const env = plainToInstance(Environment, stripBlanks(config), {
    enableImplicitConversion: true,
  });
  const errors = validateSync(env);
  if (errors.length === 0) {
    return env;
  }

  const lines = errors.map((error) => {
    const constraints = error.constraints ?? {};
    let reason = '未配置';
    if (env[error.property as keyof Environment] !== undefined) {
      // class-validator 对枚举的提示不列出可选值，这里补上
      reason = 'isEnum' in constraints
        ? `${constraints.isEnum}${LOG_LEVELS.join(', ')}`
        : Object.values(constraints).join(', ');
    }
    return `  - ${error.property}: ${reason}`;
  });
  throw new Error(`环境变量校验失败，请检查 .env：\n${lines.join('\n')}`);
}

/** Nest 的日志级别是「到某一级为止」的列表，这里把单个级别展开成列表 */
export function toNestLogLevels(level: LogLevelName): LogLevelName[] {
  return LOG_LEVELS.slice(0, LOG_LEVELS.indexOf(level) + 1);
}
