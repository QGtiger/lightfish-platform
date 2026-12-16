import { DataSource } from 'typeorm';
import { AppRegistry } from './registry';
import type { Logger } from '../trace/logger';

/** 假 DataSource：只有 getRepository 会用到，返回我们构造的假仓库 */
function fakeDataSource(find: ReturnType<typeof vi.fn>): DataSource {
  return { getRepository: () => ({ find }) } as unknown as DataSource;
}

const silentLogger: Logger = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {}, event: () => {} };

/** 一行 apps 表记录，够 map 用 */
const row = (id: string, currentVersion: number) => ({ id, currentVersion, enabled: true });

describe('AppRegistry 的加载与缓存', () => {
  it('TTL 内不查库，直接用缓存', async () => {
    const find = vi.fn().mockResolvedValue([row('app-a', 1)]);
    const registry = new AppRegistry(fakeDataSource(find), 5_000, silentLogger);

    await registry.lookup('app-a');
    await registry.lookup('app-a');
    expect(find).toHaveBeenCalledTimes(1);
    expect(await registry.lookup('app-a')).toBe('1');
    expect(registry.isReady()).toBe(true);
  });

  it('过期后重新查库，拿最新的版本和启用状态', async () => {
    const find = vi
      .fn()
      .mockResolvedValueOnce([row('app-a', 1), row('app-b', 2)])
      .mockResolvedValueOnce([row('app-a', 3)]); // app-b 被停用，app-a 出了新版本
    const registry = new AppRegistry(fakeDataSource(find), 0, silentLogger); // TTL 0 = 每次都过期

    expect(await registry.lookup('app-b')).toBe('2');
    expect(await registry.lookup('app-b')).toBeUndefined(); // 停用后不在表里
    expect(await registry.lookup('app-a')).toBe('3');
    expect(find).toHaveBeenCalledTimes(3);
  });

  it('查库失败但已有旧数据：继续用旧数据，不向上抛', async () => {
    const find = vi
      .fn()
      .mockResolvedValueOnce([row('app-a', 1)])
      .mockRejectedValueOnce(new Error('db down'));
    const registry = new AppRegistry(fakeDataSource(find), 0, silentLogger);

    await registry.lookup('app-a');
    await expect(registry.lookup('app-a')).resolves.toBe('1');
  });

  it('从未加载成功就查库失败：向上抛，下次请求立刻重试', async () => {
    const find = vi.fn().mockRejectedValue(new Error('db down'));
    const registry = new AppRegistry(fakeDataSource(find), 5_000, silentLogger);

    await expect(registry.lookup('app-a')).rejects.toThrow('db down');
    await expect(registry.lookup('app-a')).rejects.toThrow('db down');
    expect(find).toHaveBeenCalledTimes(2);
  });

  it('并发请求共用同一次加载', async () => {
    const find = vi.fn().mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve([row('app-a', 7)]), 20)),
    );
    const registry = new AppRegistry(fakeDataSource(find), 5_000, silentLogger);

    const [a, b, c] = await Promise.all([
      registry.lookup('app-a'),
      registry.lookup('app-a'),
      registry.lookup('app-a'),
    ]);
    expect(find).toHaveBeenCalledTimes(1);
    expect(a).toBe('7');
    expect(b).toBe('7');
    expect(c).toBe('7');
  });

  it('当前版本转成字符串，和 URL 版本段一致', async () => {
    const find = vi.fn().mockResolvedValue([row('app-a', 20261214000001)]);
    const registry = new AppRegistry(fakeDataSource(find), 5_000, silentLogger);
    expect(await registry.lookup('app-a')).toBe('20261214000001');
  });
});
