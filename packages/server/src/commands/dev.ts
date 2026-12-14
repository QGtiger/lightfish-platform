import { loadConfig } from "./shared/config";
import { createApp } from "./shared/server";

/**
 * 启动开发服务器
 * 加载配置并创建带有热重载功能的服务器
 */
export async function dev() {
  console.log('Starting development server...');
  const config = await loadConfig();
  createApp({
    apiDir: config.apiDir,
    databaseUrl: config.dbCredentials.url
  });
}