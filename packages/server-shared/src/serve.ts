import type { ServerType } from '@hono/node-server';
import { serve } from '@hono/node-server';
import type { Hono } from 'hono';
import type { AppEnv } from './types';

/**
 * 在独立端口上启动已构建的 Hono 应用（CLI 路径使用）。
 * @param app 已构建的 Hono 应用
 * @param port 监听端口
 * @param close 可选的资源释放回调（如数据库连接池），随优雅关闭调用
 */
export function serveApp(
  app: Hono<AppEnv>,
  port: number,
  close?: () => Promise<void>
): ServerType {
  const server = serve({ fetch: app.fetch, port });

  // 优雅关闭处理
  const shutdown = async () => {
    console.log("Shutting down server...");
    if (close) {
      await close();
    }
    server.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  console.log(`Server is running on port ${port}`);
  return server;
}
