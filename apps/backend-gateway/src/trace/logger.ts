import type { LogLevel } from '../config/environment';

/** 网关内部统一的日志接口，方便测试注入 */
export interface Logger {
  error(message: string): void;
  warn(message: string): void;
  info(message: string): void;
  debug(message: string): void;
}

const LEVEL_WEIGHT: Record<LogLevel, number> = { error: 0, warn: 1, info: 2, debug: 3 };

/**
 * 默认日志：写 stdout。trace 行是 JSON，其他是纯文本，交给外部收集器。
 */
export function createConsoleLogger(level: LogLevel): Logger {
  const enabled = (target: LogLevel) => LEVEL_WEIGHT[target] <= LEVEL_WEIGHT[level];
  return {
    error: (message) => {
      if (enabled('error')) console.error(message);
    },
    warn: (message) => {
      if (enabled('warn')) console.warn(message);
    },
    info: (message) => {
      if (enabled('info')) console.log(message);
    },
    debug: (message) => {
      if (enabled('debug')) console.log(message);
    },
  };
}
