import { buildHonoApp } from './honoServer.js';
import type { BuildAppConfig } from './honoServer.js';
import { serveApp } from './serve.js';

export type CreateHonoAppConfig = BuildAppConfig & {
  /** 监听端口 */
  port: number;
};

/**
 * 创建并启动 API 服务器（build + serve 一步到位的便捷 API）。
 * 供需要直接绑定端口的调用方使用；Vite 插件路径请改用 buildHonoApp 以中间件方式挂载。
 * @param config 应用配置（含端口）
 * @returns Hono 应用实例
 */
export async function createHonoApp(config: CreateHonoAppConfig) {
  const { port, ...rest } = config;
  const { app, close } = await buildHonoApp(rest);
  serveApp(app, port, close);
  return app;
}
