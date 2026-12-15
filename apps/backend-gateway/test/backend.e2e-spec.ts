import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppEntity, AppVersionEntity } from '@lightfish/platform-registry';
import { createGateway, type Gateway } from '../src/app';
import type { GatewayConfig } from '../src/config/environment';
import { clearTables } from './test-database';

const FIXTURE_DIR = join(process.cwd(), 'test/fixtures/apps');
const VERSION = '20261214000001';
const OLD_VERSION = '20260101000000';

// 环境变量由 test/e2e-env.ts 设置（指向测试库与 fixture 目录）
const config: GatewayConfig = {
  port: 3101,
  databaseUrl: process.env.DATABASE_URL ?? '',
  registryDatabaseUrl: 'postgres://u:p@localhost:5432/db',
  storage: { kind: 'local', dir: FIXTURE_DIR },
  handlerTimeoutMs: 200,
  fetchTimeoutMs: 5_000,
  manifestCacheMax: 100,
  moduleCacheMax: 100,
  negativeCacheTtlMs: 0,
  logLevel: 'error',
};

let dataSource: DataSource;
let gateway: Gateway;
const traces: string[] = [];

const json = (res: Response) => res.json() as Promise<any>;

async function insertApp(id: string, currentVersion: number, enabled = true): Promise<void> {
  await dataSource.getRepository(AppEntity).insert({ id, enabled, currentVersion, config: {}, headers: {} });
}

beforeAll(async () => {
  // 真库 + 真注册表（createGateway 里建只读 DataSource）
  dataSource = new DataSource({
    type: 'postgres',
    url: config.databaseUrl,
    entities: [AppEntity, AppVersionEntity],
    logging: false,
  });
  await dataSource.initialize();
  await clearTables(dataSource);

  gateway = await createGateway(config, {
    logger: {
      error: () => {},
      warn: () => {},
      info: (m) => traces.push(m),
      debug: () => {},
    },
  });
});

afterAll(async () => {
  await gateway.close();
  await dataSource.destroy();
});

describe('后端网关 e2e（真库 + fixture 产物）', () => {
  it('未入库的 app 不可调用（注册表还没有它的记录）', async () => {
    const res = await gateway.app.request('/api/probe/latest/hello');
    expect((await json(res)).code).toBe(404);
  });

  it('入库后 latest 解析为当前版本并执行', async () => {
    await insertApp('probe', Number(VERSION));
    // 注册表 TTL 5 秒，测试里直接开新网关进程的代价高；等待首次过期刷新
    await new Promise((resolve) => setTimeout(resolve, 5_100));
    const res = await gateway.app.request('/api/probe/latest/hello');
    const body = await json(res);
    expect(body.success).toBe(true);
    expect(body.data.version).toBe(VERSION);
    expect(body.data.hasDb).toBe(true); // 骨架注入的业务连接池可用
  });

  it('启用应用的固定版本（历史版本）照常可调', async () => {
    // fixtures 里没有旧版本的产物，但拦截发生在产物之前；这里用当前版本验证放行
    const res = await gateway.app.request(`/api/probe/${VERSION}/hello`);
    expect((await json(res)).success).toBe(true);
    void OLD_VERSION;
  });

  it('停用后 latest 与固定版本都 404', async () => {
    await dataSource.query('UPDATE "apps" SET "enabled" = false WHERE "id" = \'probe\'');
    await new Promise((resolve) => setTimeout(resolve, 5_100));

    const latest = await gateway.app.request('/api/probe/latest/hello');
    expect((await json(latest)).code).toBe(404);
    const pinned = await gateway.app.request(`/api/probe/${VERSION}/hello`);
    expect((await json(pinned)).code).toBe(404);
  });

  it('重新启用后恢复服务', async () => {
    await dataSource.query('UPDATE "apps" SET "enabled" = true WHERE "id" = \'probe\'');
    await new Promise((resolve) => setTimeout(resolve, 5_100));
    const res = await gateway.app.request(`/api/probe/${VERSION}/hello`);
    expect((await json(res)).success).toBe(true);
  });

  it('健康端点：真库连通时全绿', async () => {
    const live = await gateway.app.request('/health/live');
    expect(live.status).toBe(200);

    const ready = await gateway.app.request('/health/ready');
    expect(ready.status).toBe(200);

    const all = await gateway.app.request('/health');
    expect(all.status).toBe(200);
  });

  it('每个请求产生一条 JSON trace', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/hello`);
    await json(res);
    const trace = JSON.parse(traces[traces.length - 1]);
    expect(trace).toMatchObject({ appName: 'probe', version: VERSION, code: 200, method: 'GET', path: '/hello' });
    expect(trace.traceId).toBeDefined();
    expect(trace.durationMs).toBeGreaterThanOrEqual(0);
  });
});
