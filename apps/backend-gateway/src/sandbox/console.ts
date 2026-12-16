import { AsyncLocalStorage } from 'node:async_hooks';
import { consoleMethodToLevel, safeStringify, type ExecutionLog } from '../trace/trace';

/**
 * 每请求的业务日志收集上下文。
 *
 * 沙箱里的 console 是 Proxy：
 * - 无 store（模块加载期）→ 直接转发到真 console，开发期可见
 * - 有 store（handler 执行期）→ 推入当前请求的 logs[]，随 trace 一起输出
 * 并发请求各自有独立的 ALS 上下文，日志互不串扰。
 * 单请求封顶（防失控 handler 撑爆 trace）：超限丢弃并计数，trace 上 logsTruncated 可见。
 */
export const requestLogStore = new AsyncLocalStorage<{
  logs: ExecutionLog[];
  startMs: number;
  /** 超过上限被丢弃的业务日志条数 */
  dropped: number;
}>();

/** 单请求记入 trace 的业务日志条数上限 */
export const MAX_EXECUTION_LOGS = 200;
/** 单条消息的最大长度（超长截断） */
export const MAX_LOG_MESSAGE_LENGTH = 2000;

/**
 * 创建沙箱用的 Proxy console。Proxy 只建一次，缓存的模块一直持有同一个引用，
 * 每次执行时通过 ALS 路由到当前请求的 logs[]。
 */
export function createSandboxConsole(): { console: unknown } {
  const realConsole = console;
  const proxy = new Proxy(
    {},
    {
      get: (_target, prop: string) => {
        const store = requestLogStore.getStore();
        if (!store) {
          return (realConsole as unknown as Record<string, unknown>)[prop];
        }
        const level = consoleMethodToLevel(prop);
        if (!level) {
          return (realConsole as unknown as Record<string, unknown>)[prop];
        }
        return (...args: unknown[]) => {
          if (store.logs.length >= MAX_EXECUTION_LOGS) {
            store.dropped += 1;
            if (store.dropped === 1) {
              // 首次溢出留一条标记；总丢弃数在 trace 的 logsTruncated 上
              store.logs.push({
                timestamp: new Date().toISOString(),
                level: 'WARN',
                message: `业务日志超过 ${MAX_EXECUTION_LOGS} 条上限，后续省略`,
                offsetMs: Date.now() - store.startMs,
              });
            }
            return;
          }
          const message = args.map((a) => safeStringify(a)).join(' ');
          store.logs.push({
            timestamp: new Date().toISOString(),
            level,
            message:
              message.length > MAX_LOG_MESSAGE_LENGTH
                ? `${message.slice(0, MAX_LOG_MESSAGE_LENGTH)}…(truncated)`
                : message,
            offsetMs: Date.now() - store.startMs,
          });
        };
      },
    },
  );
  return { console: proxy };
}
