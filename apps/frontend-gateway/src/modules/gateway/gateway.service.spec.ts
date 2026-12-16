import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { RoutersService } from '../routers/routers.service';
import type { RouteAppSnapshot } from '../routers/routers.types';
import { GatewayService } from './gateway.service';

const demo: RouteAppSnapshot = {
  id: 'demo',
  enabled: true,
  currentVersion: 2,
  ossIndexUrl: 'https://static.example.com/demo/2/index.html',
  config: { API_URL: 'https://api.example.com' },
  headers: {},
};

const htmlResponse = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html' } });

/** 把全局的 fetch 换成 mock，返回它以便统计调用次数 */
function mockFetch() {
  return vi.spyOn(globalThis, 'fetch');
}

async function createService(overrides: Partial<{ FETCH_TIMEOUT_MS: number; HTML_CACHE_MAX: number; SERVER_API: string }> = {}) {
  const snapshot: RouteAppSnapshot[] = [demo];
  const moduleRef = await Test.createTestingModule({
    providers: [
      GatewayService,
      { provide: RoutersService, useValue: { getSnapshot: () => Promise.resolve(snapshot) } },
      {
        provide: ConfigService,
        useValue: {
          getOrThrow: (key: string) =>
            ({ FETCH_TIMEOUT_MS: 1000, HTML_CACHE_MAX: 2, SERVER_API: 'https://api.example.com', ...overrides })[key],
        },
      },
    ],
  }).compile();
  return { service: moduleRef.get(GatewayService), snapshot };
}

/** 指定版本的 demo，地址随版本变化 */
const at = (version: number): RouteAppSnapshot => ({
  ...demo,
  currentVersion: version,
  ossIndexUrl: `https://static.example.com/demo/${version}/index.html`,
  config: {},
});

describe('GatewayService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolveApp 按域名和路径在快照里找 app', async () => {
    const { service, snapshot } = await createService();
    snapshot.push({ ...demo, id: 'blog', domain: 'blog.example.com', config: {}, headers: {} });
    expect(await service.resolveApp('demo.example.com', '/')).toBeUndefined();
    expect((await service.resolveApp('blog.example.com', '/x'))?.id).toBe('blog');
  });

  it('buildPageResponse 注入配置、版本号和 app 名', async () => {
    mockFetch().mockResolvedValue(htmlResponse('<head></head><body>hi</body>'));
    const { service } = await createService();
    const page = await service.buildPageResponse(demo);
    expect(page.html).toContain(
      '<script>window.__ROUTER_APP_CONFIG__={"SERVER_API":"https://api.example.com","API_URL":"https://api.example.com","version":2,"appName":"demo"};</script></head>',
    );
    expect(page.headers).toEqual({});
  });

  it('SERVER_API：app.config 未配置时用兜底，显式配置时覆盖兜底', async () => {
    mockFetch().mockResolvedValue(htmlResponse('<head></head><body>hi</body>'));
    // demo.config 只有 API_URL → SERVER_API 走兜底
    const { service } = await createService({ SERVER_API: 'https://fallback.example.com' });
    const page = await service.buildPageResponse(demo);
    expect(page.html).toContain('"SERVER_API":"https://fallback.example.com"');
    // 显式配置 → 覆盖兜底
    const explicit = await service.buildPageResponse({
      ...demo,
      config: { SERVER_API: 'https://explicit.example.com' },
    });
    expect(explicit.html).toContain('"SERVER_API":"https://explicit.example.com"');
    expect(explicit.html).not.toContain('fallback.example.com');
  });

  it('同一个地址只请求一次，并发请求也只发一次', async () => {
    const fetchMock = mockFetch().mockResolvedValue(htmlResponse('<head></head>'));
    const { service } = await createService();
    await Promise.all([service.buildPageResponse(demo), service.buildPageResponse(demo)]);
    await service.buildPageResponse(demo);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('上游返回非 2xx 时抛错，并且不缓存失败', async () => {
    const fetchMock = mockFetch().mockResolvedValueOnce(htmlResponse('nope', 404));
    const { service } = await createService();
    await expect(service.buildPageResponse(demo)).rejects.toThrow('404');
    fetchMock.mockResolvedValueOnce(htmlResponse('<head></head>'));
    await expect(service.buildPageResponse(demo)).resolves.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('缓存满时淘汰最久没用的地址', async () => {
    const fetchMock = mockFetch().mockImplementation((url) =>
      Promise.resolve(htmlResponse(`<head></head>${String(url)}`)),
    );
    const { service } = await createService({ HTML_CACHE_MAX: 2 });
    await service.buildPageResponse(at(1));
    await service.buildPageResponse(at(2));
    await service.buildPageResponse(at(1)); // 1 被重新用到，变成最近使用
    await service.buildPageResponse(at(3)); // 挤掉 2
    fetchMock.mockClear();
    await service.buildPageResponse(at(1));
    await service.buildPageResponse(at(3));
    await service.buildPageResponse(at(2)); // 2 被淘汰了，要重新请求
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('HTML_CACHE_MAX 为 0 时不缓存', async () => {
    // 每次都要返回新的 Response，同一个响应体不能读两次
    const fetchMock = mockFetch().mockImplementation(() =>
      Promise.resolve(htmlResponse('<head></head>')),
    );
    const { service } = await createService({ HTML_CACHE_MAX: 0 });
    await service.buildPageResponse(demo);
    await service.buildPageResponse(demo);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
