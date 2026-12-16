import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalFetcher } from './local';
import { createOssFetcher } from './oss';
import { AssetStore } from './store';
import { matchRoute } from './match';
import { ManifestNotFoundError, ModuleNotFoundError, StorageAccessDeniedError, type AssetFetcher, type Manifest } from './types';
import type { Logger } from '../trace/logger';

const silentLogger: Logger = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {}, event: () => {} };
// 包内脚本（vitest / tsx）的工作目录固定是 apps/backend-gateway
const FIXTURE_DIR = join(process.cwd(), 'test/fixtures/apps');

/** 给 fetcher 包一层计数器，断言回源次数用 */
function countingFetcher(inner: AssetFetcher) {
  const counts = { manifest: 0, source: 0 };
  const fetcher: AssetFetcher = {
    name: inner.name,
    async fetchManifest(app, version) {
      counts.manifest += 1;
      return inner.fetchManifest(app, version);
    },
    async fetchSource(app, version, file) {
      counts.source += 1;
      return inner.fetchSource(app, version, file);
    },
  };
  return { fetcher, counts };
}

const storeOptions = {
  manifestCacheMax: 500,
  sourceCacheMax: 500,
  negativeCacheTtlMs: 5_000,
};

describe('matchRoute', () => {
  const manifest: Manifest = {
    routes: [
      { pattern: '/users/:id', file: 'hello.js', params: ['id'] },
      { pattern: '/users/admin', file: 'admin.js', params: [] },
      { pattern: '/hello', file: 'hello.js', params: [] },
    ],
  };

  it('动态段提取并解码', () => {
    const matched = matchRoute(manifest, '/users/a%20b');
    expect(matched?.route.file).toBe('hello.js');
    expect(matched?.params).toEqual({ id: 'a b' });
  });

  it('静态路径优先于动态段', () => {
    expect(matchRoute(manifest, '/users/admin')?.route.file).toBe('admin.js');
  });

  it('未命中返回 null', () => {
    expect(matchRoute(manifest, '/nope')).toBeNull();
  });

  it('静态段里的正则特殊字符按字面匹配', () => {
    const weird: Manifest = { routes: [{ pattern: '/v1.0/x', file: 'a.js', params: [] }] };
    expect(matchRoute(weird, '/v1.0/x')?.route.file).toBe('a.js');
    expect(matchRoute(weird, '/v1X0/x')).toBeNull();
  });
});

describe('AssetStore', () => {
  it('manifest 缓存：命中后不再回源', async () => {
    const { fetcher, counts } = countingFetcher(createLocalFetcher(FIXTURE_DIR));
    const store = new AssetStore(fetcher, storeOptions, silentLogger);

    await store.getManifest('probe', '20261214000001');
    await store.getManifest('probe', '20261214000001');
    expect(counts.manifest).toBe(1);
    expect(store.isManifestCached('probe', '20261214000001')).toBe(true);
  });

  it('并发首查只回源一次', async () => {
    const { fetcher, counts } = countingFetcher(createLocalFetcher(FIXTURE_DIR));
    const store = new AssetStore(fetcher, storeOptions, silentLogger);

    const [a, b] = await Promise.all([
      store.getSource('probe', '20261214000001', 'hello.js'),
      store.getSource('probe', '20261214000001', 'hello.js'),
    ]);
    expect(counts.source).toBe(1);
    expect(a).toBe(b);
    expect(a).toContain('hello');
  });

  it('manifest 缺失抛 ManifestNotFoundError 并进负缓存，窗口内不回源', async () => {
    const { fetcher, counts } = countingFetcher(createLocalFetcher(FIXTURE_DIR));
    const store = new AssetStore(fetcher, storeOptions, silentLogger);

    await expect(store.getManifest('probe', '19990101000001')).rejects.toBeInstanceOf(ManifestNotFoundError);
    await expect(store.getManifest('probe', '19990101000001')).rejects.toBeInstanceOf(ManifestNotFoundError);
    expect(counts.manifest).toBe(1);
    expect(store.isNegativelyCached('probe', '19990101000001')).toBe(true);
  });

  it('负缓存时长为 0 时不缓存，每次都回源', async () => {
    const { fetcher, counts } = countingFetcher(createLocalFetcher(FIXTURE_DIR));
    const store = new AssetStore(fetcher, { ...storeOptions, negativeCacheTtlMs: 0 }, silentLogger);

    await expect(store.getManifest('probe', '19990101000001')).rejects.toBeInstanceOf(ManifestNotFoundError);
    await expect(store.getManifest('probe', '19990101000001')).rejects.toBeInstanceOf(ManifestNotFoundError);
    expect(counts.manifest).toBe(2);
  });

  it('manifest 缓存容量受限时按最近使用淘汰', async () => {
    // 两个版本都成功返回，才能观察淘汰
    const inner: AssetFetcher = {
      name: 'local',
      fetchManifest: async (_app, version) => ({ routes: [{ pattern: `/${version}`, file: 'a.js', params: [] }] }),
      fetchSource: async () => '',
    };
    const { fetcher, counts } = countingFetcher(inner);
    const store = new AssetStore(fetcher, { ...storeOptions, manifestCacheMax: 1 }, silentLogger);

    await store.getManifest('demo', 'v1');
    await store.getManifest('demo', 'v2'); // 挤掉 v1
    await store.getManifest('demo', 'v1'); // 重新回源
    expect(counts.manifest).toBe(3);
  });

  it('模块源码缺失抛 ModuleNotFoundError', async () => {
    const store = new AssetStore(createLocalFetcher(FIXTURE_DIR), storeOptions, silentLogger);
    await expect(store.getSource('probe', '20261214000001', 'nope.js')).rejects.toBeInstanceOf(
      ModuleNotFoundError,
    );
  });
});

describe('本地 fetcher 的路径约定与防护', () => {
  it('按 {app}/{version}/server/{file} 读取', async () => {
    const fetcher = createLocalFetcher(FIXTURE_DIR);
    const manifest = await fetcher.fetchManifest('probe', '20261214000001');
    expect(manifest.routes.length).toBeGreaterThan(0);
    await expect(fetcher.fetchSource('probe', '20261214000001', 'hello.js')).resolves.toContain('hello');
  });

  it('拒绝越出根目录的 file', async () => {
    const fetcher = createLocalFetcher(FIXTURE_DIR);
    await expect(fetcher.fetchSource('probe', '20261214000001', '../../escape.js')).rejects.toBeInstanceOf(
      ModuleNotFoundError,
    );
  });
});

describe('OSS fetcher', () => {
  const manifest: Manifest = { routes: [{ pattern: '/hello', file: 'hello.js', params: [] }] };

  let lastUrl = '';
  async function withMockFetch(impl: typeof fetch, fn: () => Promise<void>): Promise<void> {
    const original = globalThis.fetch;
    globalThis.fetch = impl;
    try {
      await fn();
    } finally {
      globalThis.fetch = original;
    }
  }

  it('按约定拼接 URL 并解析 manifest', async () => {
    await withMockFetch(
      (async (url: any) => {
        lastUrl = String(url);
        return new Response(JSON.stringify(manifest), { status: 200 });
      }) as typeof fetch,
      async () => {
        const fetcher = createOssFetcher('https://oss.example.com/', 1000);
        const fetched = await fetcher.fetchManifest('probe', 'v1');
        expect(fetched).toEqual(manifest);
        expect(lastUrl).toBe('https://oss.example.com/probe/v1/server/manifest.json');
      },
    );
  });

  it('404 映射为 ManifestNotFoundError / ModuleNotFoundError', async () => {
    await withMockFetch(
      (async () => new Response('not found', { status: 404 })) as typeof fetch,
      async () => {
        const fetcher = createOssFetcher('https://oss.example.com', 1000);
        await expect(fetcher.fetchManifest('probe', 'v1')).rejects.toBeInstanceOf(ManifestNotFoundError);
        await expect(fetcher.fetchSource('probe', 'v1', 'hello.js')).rejects.toBeInstanceOf(
          ModuleNotFoundError,
        );
      },
    );
  });

  it('403 映射为 StorageAccessDeniedError（提示权限/签名）且不进负缓存', async () => {
    await withMockFetch(
      (async () => new Response('forbidden', { status: 403 })) as typeof fetch,
      async () => {
        const { fetcher, counts } = countingFetcher(createOssFetcher('https://oss.example.com', 1000));
        const store = new AssetStore(fetcher, { ...storeOptions, negativeCacheTtlMs: 5_000 }, silentLogger);

        const manifestError = await store.getManifest('probe', 'v1').catch((e: unknown) => e);
        expect(manifestError).toBeInstanceOf(StorageAccessDeniedError);
        expect((manifestError as Error).message).toMatch(/权限或签名/);
        // 负缓存只挂 ManifestNotFound：403 期间重复请求仍然回源，权限恢复后自动痊愈
        await store.getManifest('probe', 'v1').catch(() => undefined);
        await store.getManifest('probe', 'v1').catch(() => undefined);
        expect(counts.manifest).toBe(3);
        expect(store.isNegativelyCached('probe', 'v1')).toBe(false);
      },
    );
  });

  it('超时映射为可读错误', async () => {
    await withMockFetch(
      (async () => {
        throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
      }) as typeof fetch,
      async () => {
        const fetcher = createOssFetcher('https://oss.example.com', 1000);
        await expect(fetcher.fetchManifest('probe', 'v1')).rejects.toThrow('fetch timeout');
      },
    );
  });
});

// 供以后要测真目录结构时使用
export async function makeTempApp(manifest: Manifest, files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'gateway-assets-'));
  const serverDir = join(dir, 'demo', 'v1', 'server');
  await mkdir(serverDir, { recursive: true });
  await writeFile(join(serverDir, 'manifest.json'), JSON.stringify(manifest));
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(serverDir, name), content);
  }
  return dir;
}
