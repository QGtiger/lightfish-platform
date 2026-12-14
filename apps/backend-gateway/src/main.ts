import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { validateEnvironment } from './config/environment';
import { createGateway } from './app';
import { createConsoleLogger } from './trace/logger';

/**
 * 本地开发时读仓库根目录的 .env（容器里环境变量由 compose 注入，没有这个文件）。
 * 只补缺，不覆盖已有的进程环境变量——所以 `PORT=3001 pnpm dev:backend` 能压过 .env 里的 PORT=3000。
 */
function readEnvFile(): void {
  const path = join(process.cwd(), '..', '..', '.env');
  if (!existsSync(path)) {
    return;
  }
  for (const line of readFileSync(path, 'utf-8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const eq = trimmed.indexOf('=');
    if (eq <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

async function bootstrap(): Promise<void> {
  readEnvFile();
  const config = validateEnvironment(process.env);
  const logger = createConsoleLogger(config.logLevel);

  const { app, close } = await createGateway(config, { logger });
  const server = serve({ fetch: app.fetch, port: config.port });

  const shutdown = async () => {
    logger.info('backend-gateway shutting down...');
    server.close();
    await close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  logger.info(`backend-gateway listening on http://localhost:${config.port}`);
}

void bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
