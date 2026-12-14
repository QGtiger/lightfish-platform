import type { Context, Hono } from 'hono';
import type { RegistryLookup } from '../registry/registry';

export interface HealthDeps {
  registry: Pick<RegistryLookup, 'probe' | 'isReady'>;
}

interface HealthPayload {
  status: 'ok' | 'error';
  uptime: number;
  timestamp: string;
}

const startedAt = Date.now();

function livePayload(): HealthPayload {
  return {
    status: 'ok',
    uptime: Math.floor((Date.now() - startedAt) / 1000),
    timestamp: new Date().toISOString(),
  };
}

/**
 * 健康端点，语义与 frontend-gateway 一致：
 * - /health/live：进程活着就行，不依赖数据库
 * - /health/ready：数据库连通且接入配置完成首次加载才算就绪
 * - /health：汇总，未就绪时 503
 */
export function registerHealthRoutes(app: Hono<any>, deps: HealthDeps): void {
  const json = (c: Context, payload: HealthPayload, status: number) => c.json(payload, status as 200 | 503);

  app.get('/health/live', (c) => json(c, livePayload(), 200));

  app.get('/health/ready', async (c) => {
    const dbOk = await deps.registry.probe();
    const ready = dbOk && deps.registry.isReady();
    return json(c, { ...livePayload(), status: ready ? 'ok' : 'error' }, ready ? 200 : 503);
  });

  app.get('/health', async (c) => {
    const dbOk = await deps.registry.probe();
    const ready = dbOk && deps.registry.isReady();
    return c.json(
      {
        status: ready ? 'ok' : 'error',
        uptime: livePayload().uptime,
        timestamp: livePayload().timestamp,
        live: livePayload(),
        ready: { ...livePayload(), status: ready ? 'ok' : 'error' },
      },
      ready ? 200 : 503,
    );
  });
}
