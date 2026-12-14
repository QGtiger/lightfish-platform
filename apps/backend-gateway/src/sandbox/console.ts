import { AsyncLocalStorage } from 'node:async_hooks';
import { consoleMethodToLevel, safeStringify, type ExecutionLog } from '../trace/trace';

/**
 * 每请求的业务日志收集上下文。
 *
 * 沙箱里的 console 是 Proxy：
 * - 无 store（模块加载期）→ 直接转发到真 console，开发期可见
 * - 有 store（handler 执行期）→ 推入当前请求的 logs[]，随 trace 一起输出
 * 并发请求各自有独立的 ALS 上下文，日志互不串扰。
 */
export const requestLogStore = new AsyncLocalStorage<{ logs: ExecutionLog[]; startMs: number }>();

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
          store.logs.push({
            timestamp: new Date().toISOString(),
            level,
            message: args.map((a) => safeStringify(a)).join(' '),
            offsetMs: Date.now() - store.startMs,
          });
        };
      },
    },
  );
  return { console: proxy };
}
