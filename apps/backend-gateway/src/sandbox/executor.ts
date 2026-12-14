import vm from 'node:vm';
import { LRUCache } from 'lru-cache';
import { ServerError } from '@lightfish/server/shared';
import { createSandboxConsole, requestLogStore } from './console';
import type { RouteModule } from '../assets/types';
import type { Logger } from '../trace/logger';

/** 沙箱允许 require 的业务框架白名单（子路径也放行，如 drizzle-orm/pg-core） */
const EXTERNAL_MODULES = ['drizzle-orm', '@lightfish/server'];
/** 允许 require 的 Node 内置模块 */
const ALLOWED_BUILTINS = ['path', 'crypto', 'util', 'stream', 'buffer'];
/** 沙箱内 process.env 可见的键。数据库密码等网关配置绝不进入沙箱 */
const ENV_ALLOWLIST = ['NODE_ENV'];

export interface ExecutorOptions {
  handlerTimeoutMs: number;
  moduleCacheMax: number;
  logger: Logger;
}

interface LoadedModule {
  module: RouteModule;
  /** 编译产物所在的 vm 上下文：handler 的调用要在同一上下文内跑，超时才对同步死循环生效 */
  context: vm.Context;
  sandbox: Record<string, unknown>;
  file: string;
}

/**
 * 一次 handler 调用的引导脚本：在模块自己的上下文里执行（见 CALL_SCRIPT_SOURCE）。
 * runInContext 的 timeout 会中断同步执行——死循环 handler 到点被 V8 打断；
 * handler 返回 Promise 时（异步 handler），把 promise 挂到沙箱全局，由外层 race 兜底。
 */

/**
 * 沙箱执行器：加载（编译并缓存）与调用路由模块。
 * 未来换成 worker 线程实现时，只替换这一层的 loadModule / invokeHandler。
 */
export class VmExecutor {
  // 字段初始化器跑在构造参数赋值之前，缓存的创建放在构造函数体里
  private readonly modules: LRUCache<string, LoadedModule>;
  private readonly pending = new Map<string, Promise<LoadedModule>>();
  /** handler 调用脚本在同一 isolate 内可跨上下文复用 */
  private readonly callScript: vm.Script;

  constructor(
    /** 拉取模块源码（带缓存），由产物层提供 */
    private readonly loadSource: (appName: string, version: string, file: string) => Promise<string>,
    private readonly options: ExecutorOptions,
  ) {
    this.modules = new LRUCache<string, LoadedModule>({ max: options.moduleCacheMax });
    this.callScript = new vm.Script(CALL_SCRIPT_SOURCE);
  }

  isModuleCached(appName: string, version: string, file: string): boolean {
    return this.modules.has(`${appName}:${version}:${file}`);
  }

  async getModule(appName: string, version: string, file: string): Promise<LoadedModule> {
    const key = `${appName}:${version}:${file}`;
    const cached = this.modules.get(key);
    if (cached) {
      return cached;
    }

    let pending = this.pending.get(key);
    if (!pending) {
      pending = this.compile(appName, version, file)
        .then((loaded) => {
          this.modules.set(key, loaded);
          return loaded;
        })
        .finally(() => {
          this.pending.delete(key);
        });
      this.pending.set(key, pending);
    }
    return pending;
  }

  /**
   * 在模块所在的 vm 上下文内调用 handler。
   * - 同步执行超时（含死循环）→ runInContext 抛错 → 503
   * - 异步 handler 挂起 → 外层 Promise.race → 503（滞留的 promise 由下游超时终结）
   * 必须在 requestLogStore.run(...) 内调用，业务 console 才能路由到当前请求。
   */
  async invokeHandler(loaded: LoadedModule, c: unknown): Promise<unknown> {
    const { context, sandbox } = loaded;
    sandbox.__ctx = c;

    let timedOut = false;
    try {
      this.callScript.runInContext(context, { timeout: this.options.handlerTimeoutMs });
    } catch {
      // V8 中断同步执行时抛出的是脚本超时错误
      timedOut = true;
    }

    if (timedOut) {
      throw new ServerError('handler 执行超时', 503);
    }
    if (sandbox.__error !== undefined) {
      throw sandbox.__error as Error;
    }

    if (sandbox.__async === true) {
      const pendingPromise = sandbox.__promise as Promise<unknown>;
      let timer: NodeJS.Timeout | undefined;
      try {
        return await Promise.race([
          pendingPromise,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new ServerError('handler 执行超时', 503)), this.options.handlerTimeoutMs);
            timer.unref?.();
          }),
        ]);
      } finally {
        clearTimeout(timer);
        // 输的一方不再抛 unhandledRejection
        pendingPromise.catch(() => undefined);
      }
    }

    return sandbox.__result;
  }

  private async compile(appName: string, version: string, file: string): Promise<LoadedModule> {
    const code = await this.loadSource(appName, version, file);
    const filename = `${appName}-${version}-${file}`;

    const moduleContainer = { exports: {} as RouteModule };
    const sandboxConsole = createSandboxConsole();
    const sandboxEnv = Object.fromEntries(
      ENV_ALLOWLIST.filter((key) => key in process.env).map((key) => [key, process.env[key]]),
    );

    const sandbox: Record<string, unknown> = {
      module: moduleContainer,
      exports: moduleContainer.exports,
      require: buildWhitelistedRequire(),
      __filename: filename,
      __dirname: '/',
      ...sandboxConsole,
      fetch,
      URL,
      FormData,
      Buffer,
      setTimeout,
      setInterval,
      clearTimeout,
      Response,
      ReadableStream,
      TextDecoder,
      TextEncoder,
      Blob,
      AbortSignal,
      process: { env: sandboxEnv },
      global: null as unknown,
      // 调用脚本与结果交换用的全局槽位
      __ctx: null as unknown,
      __result: undefined,
      __error: undefined,
      __promise: undefined,
    };
    sandbox.global = sandbox;

    const context = vm.createContext(sandbox);
    const script = new vm.Script(code, { filename });
    script.runInContext(context, { timeout: 30_000 });

    const module = moduleContainer.exports;
    if (typeof module?.default !== 'function') {
      // 租户代码的确定性错误：消息对开发者可见（与旧网关一致），不算内部错误
      throw new ServerError(`route module ${file} does not export a default function`, 500);
    }
    return { module, context, sandbox, file };
  }
}

/** 白名单校验 + 宿主 require。白名单外的模块在加载与调用时都抛错 */
function buildWhitelistedRequire(): (id: string) => unknown {
  return (id: string) => {
    const isAllowed = EXTERNAL_MODULES.some((m) => id === m || id.startsWith(`${m}/`));
    const normalizedId = id.startsWith('node:') ? id.slice(5) : id;
    const isBuiltin = ALLOWED_BUILTINS.includes(normalizedId);
    if (isAllowed || isBuiltin) {
      return require(id);
    }
    // 租户代码的确定性错误：指明被拒模块，帮助开发者改依赖；不脱敏（spec：错误信息指明模块被拒绝）
    throw new ServerError(`module "${id}" is not allowed in sandbox`, 500);
  };
}

const CALL_SCRIPT_SOURCE = `
  // 结果与标记都落在沙箱全局：跨上下文只能可靠传递原始值（布尔/undefined），
  // Promise 等宿主类型在这里 instanceof 会因 realm 不同而失败
  __async = false;
  __error = undefined;
  __result = undefined;
  __promise = undefined;
  try {
    const __r = module.exports.default(__ctx);
    if (__r && typeof __r.then === 'function') {
      __async = true;
      __promise = __r;
    } else {
      __result = __r;
    }
  } catch (e) {
    // 同步抛错在这里接住：脚本正常结束，宿主从 __error 拿到原始错误；
    // 死循环则连这段脚本都跑不完，由 runInContext 的 timeout 在宿主侧抛出
    __error = e;
  }
`;
