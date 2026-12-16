import { buildHonoApp } from '@lightfish/server-shared';
import type { Hono } from 'hono';
import { createOssFetcher } from './assets/oss';
import { createLocalFetcher } from './assets/local';
import { AssetStore } from './assets/store';
import { createDispatch } from './dispatch/dispatch';
import { registerHealthRoutes } from './health/health';
import { AppRegistry } from './registry/registry';
import { VmExecutor } from './sandbox/executor';
import { createPinoLogger, type Logger } from './trace/logger';
import type { GatewayConfig } from './config/environment';

/** 组装依赖的注入口，测试可以替掉任意一块 */
export interface GatewayDeps {
  logger: Logger;
  registry: Pick<AppRegistry, 'lookup' | 'probe' | 'isReady' | 'destroy'> & {
    warmUp?: () => void;
  };
}

export interface Gateway {
  app: Hono<any>;
  /** 释放数据库连接池与注册表连接，随进程退出调用 */
  close: () => Promise<void>;
}

/**
 * 组装后端网关：注册表 + 产物存储 + 沙箱执行器接进共享骨架，
 * 再叠加健康端点。骨架负责 /api/* 解析、方法约束与响应包装。
 */
export async function createGateway(config: GatewayConfig, deps?: Partial<GatewayDeps>): Promise<Gateway> {
  const logger =
    deps?.logger ??
    (await createPinoLogger({
      logLevel: config.logLevel,
      traceDir: config.traceDir,
      traceRetentionDays: config.traceRetentionDays,
    }));

  // 注册表连业务库分离：registry 用只读连接读 lightfish_platform，
  // databaseUrl 交给骨架建业务连接池（drizzle，handler 里 c.get('db')）
  const registry = deps?.registry ?? (await AppRegistry.create(config.registryDatabaseUrl, 5_000, logger));
  registry.warmUp?.();

  const fetcher =
    config.storage.kind === 'oss'
      ? createOssFetcher(config.storage.baseUrl, config.fetchTimeoutMs)
      : createLocalFetcher(config.storage.dir);
  const assets = new AssetStore(fetcher, {
    manifestCacheMax: config.manifestCacheMax,
    sourceCacheMax: config.moduleCacheMax,
    negativeCacheTtlMs: config.negativeCacheTtlMs,
  }, logger);
  const executor = new VmExecutor(
    (appName, version, file) => assets.getSource(appName, version, file),
    { handlerTimeoutMs: config.handlerTimeoutMs, moduleCacheMax: config.moduleCacheMax, logger },
  );

  const dispatch = createDispatch({ registry, assets, executor, logger });

  // databaseUrl 交给骨架建业务连接池（drizzle，handler 里 c.get('db')）；
  // logger 注入骨架：onError / 池错误 / 启动探测都走统一出口（JSON），不再裸 console
  const { app, close } = await buildHonoApp({
    databaseUrl: config.databaseUrl,
    logger,
    onDatabaseError: (error) => logger.error(`业务连接池错误：${error.message}`),
    dynamicRouteExecutor: dispatch,
  });

  registerHealthRoutes(app, { registry });

  return {
    app,
    close: async () => {
      await close();
      // 测试注入的假注册表可能没有 destroy
      await registry.destroy?.();
    },
  };
}
