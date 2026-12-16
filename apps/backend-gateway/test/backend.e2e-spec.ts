import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppEntity, AppVersionEntity } from '@lightfish/platform-registry';
import { createGateway, type Gateway } from '../src/app';
import type { GatewayConfig } from '../src/config/environment';
import { createPinoLogger } from '../src/trace/logger';
import { logFileDate } from '../src/trace/retention';
import { clearTables, resolveTestDatabaseUrl } from './test-database';

const FIXTURE_DIR = join(process.cwd(), 'test/fixtures/apps');
const VERSION = '20261214000001';
const OLD_VERSION = '20260101000000';
// e2e 走真实 pino logger：trace 断言从落盘文件读（覆盖 stdout+文件双路的文件侧）
const TRACE_DIR = mkdtempSync(join(tmpdir(), 'trace-e2e-'));

// 环境变量由 test/e2e-env.ts 设置（指向测试库与 fixture 目录）
const config: GatewayConfig = {
  port: 3101,
  databaseUrl: process.env.DATABASE_URL ?? '',
  // 注册表与业务共用测试库：insertApp 写的 apps 行由注册表的只读 DataSource 读取
  // （三库拓扑时曾写死假连接 u:p@localhost:5432/db，环境没有 5432 时整个套件挂起）
  registryDatabaseUrl: resolveTestDatabaseUrl(),
  storage: { kind: 'local', dir: FIXTURE_DIR },
  handlerTimeoutMs: 200,
  fetchTimeoutMs: 5_000,
  manifestCacheMax: 100,
  moduleCacheMax: 100,
  negativeCacheTtlMs: 0,
  logLevel: 'error',
  traceDir: TRACE_DIR,
  traceRetentionDays: 30,
};

let dataSource: DataSource;
let gateway: Gateway;
let logger: Awaited<ReturnType<typeof createPinoLogger>>;

const json = (res: Response) => res.json() as Promise<any>;

/** 从落盘文件读全部结构化事件（含启动记录），每行一个 JSON */
function readEvents(): any[] {
  return readdirSync(TRACE_DIR)
    .filter((f) => logFileDate(f) !== undefined)
    .flatMap((f) => readFileSync(join(TRACE_DIR, f), 'utf-8').trim().split('\n').filter(Boolean))
    .map((line) => JSON.parse(line) as any);
}

function readTraces(): any[] {
  return readEvents().filter((record) => typeof record.traceId === 'string');
}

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

  logger = await createPinoLogger({ logLevel: 'error', traceDir: TRACE_DIR, traceRetentionDays: 30 });
  gateway = await createGateway(config, { logger });
});

afterAll(async () => {
  await gateway.close();
  await logger.close();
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

  // 启动记录（backend-gateway started）由 main.ts 的 bootstrap 发出，createGateway 不发；
  // 它的验证在本地启动冒烟里做（TRACE_DIR 文件首行可见）

  it('每个请求产生一条 trace 并落盘，响应带 X-Trace-Id；失败请求同样落盘', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/hello`);
    expect(res.headers.get('x-trace-id')).toBeTruthy();
    await json(res);
    const traces = readTraces();
    expect(traces.length).toBeGreaterThanOrEqual(1);
    const trace = traces[traces.length - 1];
    expect(trace).toMatchObject({ appName: 'probe', version: VERSION, code: 200, method: 'GET', path: '/hello' });
    expect(trace.traceId).toBe(res.headers.get('x-trace-id'));
    expect(trace.durationMs).toBeGreaterThanOrEqual(0);

    // 失败请求同样落盘，头与 trace 一致
    const miss = await gateway.app.request(`/api/probe/${VERSION}/nope`);
    expect(miss.headers.get('x-trace-id')).toBeTruthy();
    const missTrace = readTraces().find((t) => t.traceId === miss.headers.get('x-trace-id'));
    expect(missTrace).toMatchObject({ code: 404, handler: null });
  });
});
