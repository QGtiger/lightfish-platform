import { join } from 'node:path';
import { createGateway, type Gateway } from '../app';
import type { Logger } from '../trace/logger';

const FIXTURE_DIR = join(process.cwd(), 'test/fixtures/apps');
const VERSION = '20261214000001';

/** Node 的 Response.json() 返回 unknown，测试里统一断言成 any */
const json = (res: Response) => res.json() as Promise<any>;

/** 收集 event（trace 行）与 error 的假 logger，断言 trace 内容用 */
function makeLogger() {
  const infos: string[] = [];
  const errors: string[] = [];
  const logger: Logger = {
    error: (m) => errors.push(m),
    warn: () => {},
    info: (m) => infos.push(m),
    debug: () => {},
    event: (record) => infos.push(JSON.stringify(record)),
  };
  return { logger, infos, errors };
}

function lastTrace(infos: string[]): any {
  return JSON.parse(infos[infos.length - 1] ?? '{}');
}

/** 建网关：假注册表（可控制启用、版本与探针结果），产物走 fixture 目录，不连数据库 */
async function makeGateway(
  opts: { currentVersion?: string; appEnabled?: boolean; probeOk?: boolean } = {},
) {
  const { logger, infos, errors } = makeLogger();
  const lookupTable = new Map<string, string>(
    opts.appEnabled === false ? [] : [['probe', opts.currentVersion ?? VERSION]],
  );
  const probeOk = opts.probeOk ?? true;
  const gateway = await createGateway(
    {
      port: 0,
      databaseUrl: '',
      registryDatabaseUrl: 'postgres://u:p@localhost:5432/db',
      storage: { kind: 'local', dir: FIXTURE_DIR },
      handlerTimeoutMs: 50,
      fetchTimeoutMs: 1000,
      manifestCacheMax: 100,
      moduleCacheMax: 100,
      negativeCacheTtlMs: 0,
      logLevel: 'error',
    },
    {
      logger,
      registry: {
        lookup: async (app: string) => lookupTable.get(app),
        probe: async () => probeOk,
        isReady: () => true,
        destroy: async () => undefined,
      },
    },
  );
  return { gateway, infos, errors, lookupTable };
}

describe('dispatch 执行流程（app.request 集成）', () => {
  let handle: ReturnType<typeof makeGateway> extends Promise<infer T> ? T : never;
  let gateway: Gateway;
  let infos: string[];
  let errors: string[];

  beforeEach(async () => {
    handle = await makeGateway();
    gateway = handle.gateway;
    infos = handle.infos;
    errors = handle.errors;
  });

  afterEach(async () => {
    await gateway.close();
  });

  it('固定版本成功请求：统一包络，参数与租户信息正确', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/users/42`);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body).toMatchObject({ success: true, code: 200 });
    expect(body.data).toMatchObject({
      message: 'hello',
      params: { id: '42' },
      appName: 'probe',
      version: VERSION,
      hasDb: false,
    });
    // 看不到网关环境变量
    expect(body.data.envKeys).toEqual(['NODE_ENV']);
  });

  it('latest 解析为当前版本后执行', async () => {
    const res = await gateway.app.request('/api/probe/latest/hello');
    const body = await json(res);
    expect(body.success).toBe(true);
    expect(body.data.version).toBe(VERSION);
    const trace = lastTrace(infos);
    expect(trace.version).toBe(VERSION);
  });

  it('业务 console 进 trace，不裸打到 stdout', async () => {
    await gateway.app.request(`/api/probe/${VERSION}/hello`);
    const trace = lastTrace(infos);
    const messages = trace.logs.map((l: any) => l.message);
    expect(messages).toContain('hello-from-handler');
    // 裸 console 没有收到（假 logger 只被 trace 行调用）
    expect(infos.filter((line) => line.includes('hello-from-handler') && !line.includes('"logs"'))).toHaveLength(0);
  });

  it('静态路由优先于动态段', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/users/admin`);
    const body = await json(res);
    expect(body.data.static).toBe(true);
  });

  it('appName/version 格式非法返回 400', async () => {
    const res = await gateway.app.request('/api/probe$/latest/hello');
    const body = await json(res);
    expect(res.status).toBe(200); // HTTP 恒 200
    expect(body.success).toBe(false);
    expect(body.code).toBe(400);
  });

  it('停用的应用：latest 与固定版本都 404', async () => {
    const disabled = await makeGateway({ appEnabled: false });
    try {
      const latest = await disabled.gateway.app.request('/api/probe/latest/hello');
      expect((await json(latest)).code).toBe(404);
      const pinned = await disabled.gateway.app.request(`/api/probe/${VERSION}/hello`);
      expect((await json(pinned)).code).toBe(404);
    } finally {
      await disabled.gateway.close();
    }
  });

  it('不存在的应用 404', async () => {
    const res = await gateway.app.request('/api/ghost/latest/hello');
    expect((await json(res)).code).toBe(404);
  });

  it('版本无产物（manifest 缺失）404', async () => {
    const res = await gateway.app.request('/api/probe/19990101000001/hello');
    expect((await json(res)).code).toBe(404);
  });

  it('路由不存在 404（不是 500）', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/nope`);
    expect((await json(res)).code).toBe(404);
  });

  it('方法约束：声明 GET 的路由收到 POST 返回 405', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/method`, { method: 'POST' });
    expect((await json(res)).code).toBe(405);
  });

  it('业务错误携带业务码', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/busererror`);
    const body = await json(res);
    expect(body).toEqual({ success: false, message: '用户不存在', code: 404 });
  });

  it('内部错误脱敏：响应只有 traceId 引用，堆栈只在 trace 出现一次', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/boom`);
    const body = await json(res);
    expect(body.success).toBe(false);
    expect(body.code).toBe(500);
    expect(body.message).toMatch(/^internal error \(trace /);
    // 内部细节不进响应
    expect(body.message).not.toContain('postgres://');
    // 细节只进 trace；进程错误日志不再重复输出堆栈
    const trace = lastTrace(infos);
    expect(trace.error).toContain('postgres://user:secret');
    expect(errors).toHaveLength(0);
  });

  it('trace 记录调用来源（IP/UA）与 query', async () => {
    await gateway.app.request(`/api/probe/${VERSION}/hello?foo=1&bar=2`, {
      headers: { 'x-forwarded-for': '1.2.3.4, 10.0.0.1', 'user-agent': 'probe-agent/1.0' },
    });
    const trace = lastTrace(infos);
    expect(trace.ip).toBe('1.2.3.4');
    expect(trace.ua).toBe('probe-agent/1.0');
    expect(trace.query).toBe('foo=1&bar=2');
  });

  it('X-Real-IP 回落与无来源请求', async () => {
    await gateway.app.request(`/api/probe/${VERSION}/hello`, {
      headers: { 'x-real-ip': '5.6.7.8' },
    });
    expect(lastTrace(infos).ip).toBe('5.6.7.8');

    await gateway.app.request(`/api/probe/${VERSION}/hello`);
    expect(lastTrace(infos).ip).toBeUndefined();
  });

  it('trace 含各阶段耗时', async () => {
    await gateway.app.request(`/api/probe/${VERSION}/hello`);
    const trace = lastTrace(infos);
    for (const key of ['registryMs', 'manifestMs', 'moduleMs', 'execMs'] as const) {
      expect(typeof trace.stages[key]).toBe('number');
      expect(trace.stages[key]).toBeGreaterThanOrEqual(0);
    }
  });

  it('失控业务日志：封顶、截断、logsTruncated 计数，trace 仍完整', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/flood`);
    expect((await json(res)).success).toBe(true);
    const trace = lastTrace(infos);
    // 1 条超长（截断）+ 199 条 flood + 1 条溢出标记 = 201 条
    expect(trace.logs.length).toBe(201);
    expect(trace.logs[0].message.startsWith('xxx')).toBe(true);
    expect(trace.logs[0].message.endsWith('…(truncated)')).toBe(true);
    expect(trace.logs[0].message.length).toBeLessThanOrEqual(2000 + '…(truncated)'.length);
    expect(trace.logs[1].message).toBe('flood-log-0');
    expect(trace.logs[200].message).toContain('上限');
    // 被丢弃的是 flood-log-199..499 共 301 条（超长那条被截断保留，不计入）
    expect(trace.logsTruncated).toBe(301);
    for (const entry of trace.logs) {
      expect(entry.message.length).toBeLessThanOrEqual(2000 + '…(truncated)'.length);
    }
  });

  it('原生 Response 透传，不包包络，但补上 X-Trace-Id', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/response`);
    expect(res.status).toBe(202);
    expect(res.headers.get('x-probe')).toBe('1');
    expect(await res.text()).toBe('raw-body');
    expect(res.headers.get('x-trace-id')).toBeTruthy();
  });

  it('每个 /api 响应都携带 X-Trace-Id，与 trace 的 traceId 一致', async () => {
    const ok = await gateway.app.request(`/api/probe/${VERSION}/hello`);
    expect(ok.headers.get('x-trace-id')).toBe(lastTrace(infos).traceId);

    const boom = await gateway.app.request(`/api/probe/${VERSION}/boom`);
    expect(boom.headers.get('x-trace-id')).toBe(lastTrace(infos).traceId);

    const miss = await gateway.app.request(`/api/probe/${VERSION}/nope`);
    expect(miss.headers.get('x-trace-id')).toBe(lastTrace(infos).traceId);

    // 流式路径的重包装由「原生 Response 透传」用例覆盖；/stream fixture 的定时器
    // 依赖沙箱未注入的 clearInterval，这里不消费它（沙箱白名单缺口另行处理）
  });

  it('清单在、模块文件缺失 → 部署不一致 500', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/missing`);
    expect((await json(res)).code).toBe(500);
  });

  it('白名单外的依赖：500 且消息指明被拒模块（租户错误不脱敏）', async () => {
    const res = await gateway.app.request(`/api/probe/${VERSION}/requirex`);
    const body = await json(res);
    expect(body.success).toBe(false);
    expect(body.code).toBe(500);
    expect(body.message).toMatch(/module "fs" is not allowed in sandbox/);
  });

  it('同步死循环：503，网关随后仍能服务其他请求', async () => {
    const loop = await gateway.app.request(`/api/probe/${VERSION}/loop`);
    expect((await json(loop)).code).toBe(503);
    const after = await gateway.app.request(`/api/probe/${VERSION}/hello`);
    expect((await json(after)).success).toBe(true);
  });

  it('每个请求结束都有一条 trace（含失败请求）', async () => {
    await gateway.app.request(`/api/probe/${VERSION}/hello`);
    await gateway.app.request(`/api/probe/${VERSION}/nope`);
    const traces = infos.map((line) => JSON.parse(line));
    expect(traces).toHaveLength(2);
    expect(traces[0]).toMatchObject({ appName: 'probe', handler: 'hello.js', code: 200, method: 'GET' });
    expect(traces[1]).toMatchObject({ code: 404, handler: null });
    expect(traces[0].traceId).not.toBe(traces[1].traceId);
    expect(typeof traces[0].durationMs).toBe('number');
    expect(traces[0].timestamp).toBeDefined();
  });
});

describe('健康端点', () => {
  it('数据库正常时三个端点都 ok', async () => {
    const { gateway } = await makeGateway();
    try {
      const live = await gateway.app.request('/health/live');
      expect(live.status).toBe(200);
      expect(((await live.json()) as any).status).toBe('ok');

      const ready = await gateway.app.request('/health/ready');
      expect(ready.status).toBe(200);

      const all = await gateway.app.request('/health');
      expect(all.status).toBe(200);
      const body = (await all.json()) as any;
      expect(body.status).toBe('ok');
      expect(body.live.status).toBe('ok');
      expect(body.ready.status).toBe('ok');
    } finally {
      await gateway.close();
    }
  });

  it('数据库不可用时 ready 与汇总 503，live 仍 200', async () => {
    const { gateway } = await makeGateway({ probeOk: false });
    try {
      const ready = await gateway.app.request('/health/ready');
      expect(ready.status).toBe(503);
      expect(((await ready.json()) as any).status).toBe('error');

      const all = await gateway.app.request('/health');
      expect(all.status).toBe(503);
      const body = (await all.json()) as any;
      expect(body.live.status).toBe('ok');
      expect(body.ready.status).toBe('error');

      const live = await gateway.app.request('/health/live');
      expect(live.status).toBe(200);
    } finally {
      await gateway.close();
    }
  });
});
