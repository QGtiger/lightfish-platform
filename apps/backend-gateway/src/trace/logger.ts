import { join } from 'node:path';
import { pino } from 'pino';
import createRollStream from 'pino-roll';
import type { LogLevel } from '../config/environment';
import { sweepExpiredLogs } from './retention';

/** 网关内部统一的日志接口，方便测试注入 */
export interface Logger {
  error(message: string): void;
  warn(message: string): void;
  info(message: string): void;
  debug(message: string): void;
  /** 结构化事件（请求 trace、启动记录）：对象字段摊平，恒写，不受日志级别影响 */
  event(record: Record<string, unknown>): void;
}

export interface PinoBackedLogger extends Logger {
  /** flush 并关闭底层文件流，随进程退出调用 */
  close(): Promise<void>;
}

const LEVEL_WEIGHT: Record<LogLevel, number> = { error: 0, warn: 1, info: 2, debug: 3 };
const SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;

type StreamEntry = pino.StreamEntry;

/**
 * pino 双路实现：stdout 恒路；配置 traceDir 时加 pino-roll 按天文件路。
 * - 文件路用同步 SonicBoom（sync: true）：量级小，同步写换来确定的落盘语义与可测性；
 *   不用 pino 的 transport 选项——那会起 worker 线程，2核2G 上没必要
 * - 普通字符串消息按 logLevel 在 adapter 内门控；event()（trace 行、启动记录）恒写——
 *   trace 的产生不受日志级别影响是 request-tracing spec 的要求
 * - 文件路不可用（目录建不了等）不挡启动：只保留 stdout
 * - 文件命名 backend.<yyyy-MM-dd>.log（本地时区，容器注入 TZ=Asia/Shanghai）
 */
export async function createPinoLogger(options: {
  logLevel: LogLevel;
  traceDir?: string;
  traceRetentionDays?: number;
}): Promise<PinoBackedLogger> {
  const streams: StreamEntry[] = [{ stream: process.stdout, level: 'trace' }];
  let fileDest: Awaited<ReturnType<typeof createRollStream>> | undefined;
  let sweeper: NodeJS.Timeout | undefined;

  if (options.traceDir) {
    try {
      fileDest = await createRollStream({
        file: join(options.traceDir, 'backend'),
        frequency: 'daily',
        dateFormat: 'yyyy-MM-dd',
        mkdir: true,
        sync: true,
      });
      streams.push({ stream: fileDest, level: 'trace' });

      // 启动清一次过期文件，此后每天扫一次（unref，不挡进程退出）
      const retentionDays = options.traceRetentionDays ?? 30;
      sweepExpiredLogs(options.traceDir, retentionDays);
      sweeper = setInterval(() => sweepExpiredLogs(options.traceDir!, retentionDays), SWEEP_INTERVAL_MS);
      sweeper.unref?.();
    } catch (error) {
      console.warn(
        `[logger] 日志落盘不可用，仅输出 stdout：${error instanceof Error ? error.message : String(error)}`,
      );
      fileDest = undefined;
    }
  }

  const core = pino(
    {
      level: 'trace',
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
    },
    pino.multistream(streams),
  );

  const enabled = (target: LogLevel) => LEVEL_WEIGHT[target] <= LEVEL_WEIGHT[options.logLevel];

  return {
    error: (message) => {
      if (enabled('error')) core.error(message);
    },
    warn: (message) => {
      if (enabled('warn')) core.warn(message);
    },
    info: (message) => {
      if (enabled('info')) core.info(message);
    },
    debug: (message) => {
      if (enabled('debug')) core.debug(message);
    },
    event: (record) => core.info(record),
    close: async () => {
      if (sweeper) {
        clearInterval(sweeper);
      }
      core.flush();
      const dest = fileDest;
      if (dest) {
        // sync 模式下写入本就同步落盘：flush 兜底 + destroy 关闭文件描述符
        // （SonicBoom v4 的 end() 不收回调，不能用 promise 包它）
        try {
          dest.flushSync();
        } catch {
          // fd 未就绪或已关闭：忽略
        }
        dest.destroy();
      }
    },
  };
}
