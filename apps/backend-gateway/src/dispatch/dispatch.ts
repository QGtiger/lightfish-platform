import type { Context } from 'hono';
import { ServerError, isServerError } from '@lightfish/server-shared';
import { matchRoute } from '../assets/match';
import type { AssetStore } from '../assets/store';
import { ManifestNotFoundError, ModuleNotFoundError } from '../assets/types';
import type { AppRegistry } from '../registry/registry';
import type { VmExecutor } from '../sandbox/executor';
import { requestLogStore } from '../sandbox/console';
import { newTraceId, writeTrace, type ExecutionLog } from '../trace/trace';
import type { Logger } from '../trace/logger';

/** appName：字母数字与 . _ -；version：latest 或纯数字 */
const APP_NAME_PATTERN = /^[A-Za-z0-9._-]+$/;
const VERSION_PATTERN = /^(?:latest|\d+)$/;

/** 与 @lightfish/server-shared 的 RouteModule 保持同形（该类型未单独导出） */
type RouteMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'OPTIONS' | 'HEAD';

/** buildHonoApp 传入的执行器签名（来自 @lightfish/server-shared 的类型） */
export type DynamicRouteExecutor = (
  c: Context<any>,
  requestPath: string,
  config: {
    checkRouteModule: (routeModule: { default: (c: any) => unknown; method?: RouteMethod | RouteMethod[] }) => void;
    appName: string;
    version: string;
  },
) => Promise<unknown>;

export interface DispatchDeps {
  registry: Pick<AppRegistry, 'lookup'>;
  assets: AssetStore;
  executor: VmExecutor;
  logger: Logger;
}

/**
 * /api/{appName}/{version}/* 的执行流程：
 * 校验 → 停用拦截 → 取 manifest → 匹配路由 → 加载模块 → 执行 → 统一包络（骨架负责包装）。
 * 每个请求结束（无论成败）写一条 trace；内部错误的细节只进 trace，响应只带 traceId。
 */
export function createDispatch(deps: DispatchDeps): DynamicRouteExecutor {
  return async (c, requestPath, { checkRouteModule, appName, version }) => {
    const traceId = newTraceId(appName);
    const startMs = Date.now();
    const logs: ExecutionLog[] = [];

    let resolvedVersion = version;
    let handler: string | null = null;
    let code = 200;
    let errorDetail: string | undefined;

    try {
      // 1. 租户与版本格式校验（骨架只做了 split，格式在这里把关）
      if (!APP_NAME_PATTERN.test(appName) || !VERSION_PATTERN.test(version)) {
        code = 400;
        throw new ServerError('invalid appName or version', 400);
      }

      // 2. 停用拦截：启用表里没有的 app，latest 与固定版本一律 404
      const enabledVersion = await deps.registry.lookup(appName);
      if (enabledVersion === undefined) {
        code = 404;
        throw new ServerError('app not found', 404);
      }
      if (version === 'latest') {
        resolvedVersion = enabledVersion;
      }

      // 3. manifest（缺失 → 404 + 负缓存）
      let manifest;
      try {
        manifest = await deps.assets.getManifest(appName, resolvedVersion);
      } catch (error) {
        if (error instanceof ManifestNotFoundError) {
          code = 404;
          throw new ServerError('no artifacts for this version', 404);
        }
        throw error;
      }

      // 4. 路由匹配
      const matched = matchRoute(manifest, requestPath);
      if (!matched) {
        code = 404;
        throw new ServerError(`route ${requestPath} not found`, 404);
      }
      handler = matched.route.file;

      // 给 handler 准备上下文：路由参数、租户信息（与旧网关、开发态一致）
      c.set('params', matched.params);
      c.set('appName', appName);
      c.set('version', resolvedVersion);

      // 5. 加载模块（清单在、文件不在 → 部署不一致 → 500）
      let loaded;
      try {
        loaded = await deps.executor.getModule(appName, resolvedVersion, matched.route.file);
      } catch (error) {
        if (error instanceof ModuleNotFoundError) {
          code = 500;
          throw new ServerError('route module missing (deployment inconsistent)', 500);
        }
        throw error;
      }

      // 6. 方法约束（骨架提供的校验，非法 → 405）
      // 骨架的 method 类型是字面量联合，我们产物层是宽松的 string；校验内部只做 toUpperCase 比较，收窄安全
      checkRouteModule(loaded.module as unknown as { default: (c: any) => unknown });

      // 7. drizzle 跨版本列名缓存清理（同名表在不同版本产物间会碰撞）
      (c.get('db') as { dialect?: { casing?: { clearCache?: () => void } } } | undefined)?.dialect?.casing?.clearCache?.();

      // 8. 执行：进入 ALS 作用域，业务 console 路由到本次请求的 logs
      const result = await requestLogStore.run({ logs, startMs }, () =>
        deps.executor.invokeHandler(loaded, c),
      );
      if (result instanceof Response) {
        code = result.status;
      }
      return result;
    } catch (error) {
      if (isServerError(error)) {
        code = error.code;
        errorDetail = error.message;
        throw error;
      }
      code = 500;
      // 内部错误：细节（含堆栈）只进 trace 和进程日志，响应换成 traceId 引用
      errorDetail = error instanceof Error ? (error.stack ?? error.message) : String(error);
      deps.logger.error(`[${traceId}] ${errorDetail}`);
      throw new Error(`internal error (trace ${traceId})`);
    } finally {
      writeTrace(deps.logger, {
        traceId,
        timestamp: new Date(startMs).toISOString(),
        appName,
        version: resolvedVersion,
        method: c.req.method,
        path: requestPath,
        handler,
        code,
        durationMs: Date.now() - startMs,
        logs,
        ...(errorDetail !== undefined ? { error: errorDetail } : {}),
      });
    }
  };
}
