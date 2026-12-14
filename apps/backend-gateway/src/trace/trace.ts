import type { Logger } from './logger';

/** 业务代码一条 console 输出 */
export interface ExecutionLog {
  /** 绝对时间 */
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';
  message: string;
  /** 相对请求开始的偏移（毫秒） */
  offsetMs: number;
}

/** 一次请求的完整 trace，落 stdout 的是它的 JSON */
export interface RequestTrace {
  traceId: string;
  timestamp: string;
  appName: string;
  /** 解析后的具体版本 */
  version: string;
  method: string;
  /** 应用内路径 */
  path: string;
  /** 命中的路由文件，未命中时为 null */
  handler: string | null;
  /** 响应业务码（HTTP 状态码恒为 200，真正的状态码在这里） */
  code: number;
  durationMs: number;
  logs: ExecutionLog[];
  /** 失败原因摘要（内部错误只进这里，不进响应） */
  error?: string;
}

const CONSOLE_LEVEL_MAP: Record<string, ExecutionLog['level']> = {
  log: 'INFO',
  info: 'INFO',
  warn: 'WARN',
  error: 'ERROR',
  debug: 'DEBUG',
};

/** 安全序列化：循环引用、Error、bigint 都转成可读文本 */
export function safeStringify(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value instanceof Error) {
    return `${value.name}: ${value.message}`;
  }
  try {
    return JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? String(v) : v)) ?? String(value);
  } catch {
    return String(value);
  }
}

export function consoleMethodToLevel(method: string): ExecutionLog['level'] | undefined {
  return CONSOLE_LEVEL_MAP[method];
}

/** 把一条 trace 写进日志（JSON 一行）。trace 的输出级别固定用 info */
export function writeTrace(logger: Logger, trace: RequestTrace): void {
  logger.info(JSON.stringify(trace));
}

export function newTraceId(appName: string): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `req-${appName}-${Date.now().toString(36)}-${random}`;
}
