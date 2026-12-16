import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { validateEnvironment } from './config/environment';
import { createGateway } from './app';
import { createPinoLogger } from './trace/logger';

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

/** 从随包的 package.json 取构建版本（容器与本地都把它放在入口上一级） */
function readBuildVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(join(__dirname, '../package.json'), 'utf-8')) as { version?: string };
    return pkg.version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

async function bootstrap(): Promise<void> {
  readEnvFile();
  const config = validateEnvironment(process.env);
  const logger = await createPinoLogger({
    logLevel: config.logLevel,
    traceDir: config.traceDir,
    traceRetentionDays: config.traceRetentionDays,
  });

  const { app, close } = await createGateway(config, { logger });
  const server = serve({ fetch: app.fetch, port: config.port });

  // 启动记录：结构化事件（恒写），让历史日志能对应到产生它的构建与配置
  logger.event({
    msg: 'backend-gateway started',
    version: readBuildVersion(),
    port: config.port,
    storage: config.storage.kind,
    logLevel: config.logLevel,
    traceDir: config.traceDir ?? null,
  });

  const shutdown = async () => {
    logger.info('backend-gateway shutting down...');
    server.close();
    await close();
    // flush 并关闭日志文件流后再退出
    await logger.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
