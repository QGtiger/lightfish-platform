import getPort from 'get-port';
import { createHonoApp } from '@lightfish/server-shared';
import { createRouteResolver } from './routeResolver';
import type { RouteModule } from '@lightfish/server-shared';

type AppConfig = {
  apiDir: string;
  databaseUrl: string;
  resolveModule?: (filePath: string) => RouteModule | Promise<RouteModule>;
};

/**
 * 创建并启动 API 服务器（独立 CLI 路径）。
 * 端口解析：process.env.PORT 有则用，否则 get-port 偏好 3000、被占则随机。
 * @param config 服务器配置（不含端口）
 * @returns Hono 应用实例
 */
export async function createApp(config: AppConfig) {
  const { apiDir, resolveModule, databaseUrl: connectionString } = config;

  const resolver = createRouteResolver({ apiDir, resolveModule });

  const port = process.env.PORT
    ? Number(process.env.PORT)
    : await getPort({ port: 3000 });

  return createHonoApp({
    port,
    databaseUrl: connectionString,
    dynamicRouteExecutor: resolver.dynamicRouteExecutor,
  });
}
