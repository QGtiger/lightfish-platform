import { join } from 'node:path';
import { ServerError } from '@lightfish/server-shared';
import { createLocalFetcher } from '../assets/local';
import { AssetStore } from '../assets/store';
import { VmExecutor } from './executor';
import { requestLogStore } from './console';
import type { Logger } from '../trace/logger';

const silentLogger: Logger = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {}, event: () => {} };
const FIXTURE_DIR = join(process.cwd(), 'test/fixtures/apps');

/** 测试用 50ms 超时，死循环与挂起用例不必等 10 秒 */
function makeExecutor(logger: Logger = silentLogger) {
  const store = new AssetStore(
    createLocalFetcher(FIXTURE_DIR),
    { manifestCacheMax: 100, sourceCacheMax: 100, negativeCacheTtlMs: 0 },
    logger,
  );
  const executor = new VmExecutor(
    (app, version, file) => store.getSource(app, version, file),
    { handlerTimeoutMs: 50, moduleCacheMax: 100, logger },
  );
  return { store, executor };
}

describe('VmExecutor 的沙箱约束', () => {
  it('正常加载并调用：默认导出必须是函数', async () => {
    const { store, executor } = makeExecutor();
    const module = await executor.getModule('probe', '20261214000001', 'hello.js');
    const logs: never[] = [];
    const result = await requestLogStore.run({ logs, startMs: Date.now(), dropped: 0 }, () =>
      executor.invokeHandler(module, { get: (key: string) => (key === 'params' ? { id: '42' } : undefined) }),
    );
    expect((result as any).message).toBe('hello');
    expect((result as any).params).toEqual({ id: '42' });
    expect(store).toBeDefined();
  });

  it('模块没有默认导出时报错', async () => {
    const { store, executor } = makeExecutor();
    // manifest 没有这个文件 → 来源层先报 ModuleNotFound；这里直接给一段没有 default 的代码
    await expect(
      executor.getModule('probe', '20261214000001', 'hello.js'),
    ).resolves.toBeDefined();
    void store;
    const bad = new VmExecutor(async () => 'module.exports = {};', {
      handlerTimeoutMs: 50,
      moduleCacheMax: 10,
      logger: silentLogger,
    });
    await expect(bad.getModule('x', 'v1', 'a.js')).rejects.toThrow(/does not export a default function/);
  });

  it('白名单内的模块可用（业务框架与内置模块）', async () => {
    const executor = new VmExecutor(
      async () =>
        [
          'const path = require("path");',
          'const { ServerError } = require("@lightfish/server/shared");',
          'module.exports.default = () => ({ sep: path.sep, errName: ServerError.name });',
        ].join('\n'),
      { handlerTimeoutMs: 100, moduleCacheMax: 10, logger: silentLogger },
    );
    const module = await executor.getModule('x', 'v1', 'ok.js');
    const logs: never[] = [];
    const result = (await requestLogStore.run({ logs, startMs: Date.now(), dropped: 0 }, () =>
      executor.invokeHandler(module, null),
    )) as any;
    expect(result.sep).toBe('/');
    // 跨 realm 不能用 instanceof，按名字断言 require 拿到的是业务框架的错误类
    expect(result.errName).toBe('ServerError');
  });

  it('白名单外的模块在调用时被拒绝', async () => {
    const { store, executor } = makeExecutor();
    const module = await executor.getModule('probe', '20261214000001', 'requirex.js');
    const logs: never[] = [];
    await expect(
      requestLogStore.run({ logs, startMs: Date.now(), dropped: 0 }, () => executor.invokeHandler(module, null)),
    ).rejects.toThrow(/not allowed in sandbox/);
    void store;
  });

  it('沙箱内只看到环境变量白名单键，DATABASE_URL 不可见', async () => {
    const { store, executor } = makeExecutor();
    const module = await executor.getModule('probe', '20261214000001', 'env-probe.js');
    const logs: never[] = [];
    const result = (await requestLogStore.run({ logs, startMs: Date.now(), dropped: 0 }, () =>
      executor.invokeHandler(module, null),
    )) as any;
    expect(result.envKeys).toEqual(['NODE_ENV']);
    expect(result.dbUrlVisible).toBe(false);
    void store;
  });

  it('同步死循环被超时中断并转 503，进程仍能执行下一个 handler', async () => {
    const { store, executor } = makeExecutor();
    const loop = await executor.getModule('probe', '20261214000001', 'loop.js');
    const logs: never[] = [];
    await expect(
      requestLogStore.run({ logs, startMs: Date.now(), dropped: 0 }, () => executor.invokeHandler(loop, null)),
    ).rejects.toBeInstanceOf(ServerError);
    await expect(
      requestLogStore.run({ logs, startMs: Date.now(), dropped: 0 }, () => executor.invokeHandler(loop, null)),
    ).rejects.toMatchObject({ code: 503 });

    // 死循环之后，网关还能正常执行别的 handler
    const hello = await executor.getModule('probe', '20261214000001', 'hello.js');
    const result = await requestLogStore.run({ logs, startMs: Date.now(), dropped: 0 }, () =>
      executor.invokeHandler(hello, { get: () => undefined }),
    );
    expect((result as any).message).toBe('hello');
    void store;
  });

  it('异步挂起的 handler 由外层超时兜底转 503', async () => {
    const { store, executor } = makeExecutor();
    const hang = await executor.getModule('probe', '20261214000001', 'hang.js');
    const logs: never[] = [];
    await expect(
      requestLogStore.run({ logs, startMs: Date.now(), dropped: 0 }, () => executor.invokeHandler(hang, null)),
    ).rejects.toMatchObject({ code: 503 });
    void store;
  });

  it('模块缓存：同一文件只编译一次', async () => {
    let compileCount = 0;
    const executor = new VmExecutor(
      async () => {
        compileCount += 1;
        return 'module.exports.default = () => 1;';
      },
      { handlerTimeoutMs: 100, moduleCacheMax: 10, logger: silentLogger },
    );
    await executor.getModule('x', 'v1', 'a.js');
    await executor.getModule('x', 'v1', 'a.js');
    expect(compileCount).toBe(1);
    expect(executor.isModuleCached('x', 'v1', 'a.js')).toBe(true);
  });

  it('handler 抛出的错误原样向上传', async () => {
    const executor = new VmExecutor(
      async () => 'module.exports.default = () => { throw new Error("boom"); };',
      { handlerTimeoutMs: 100, moduleCacheMax: 10, logger: silentLogger },
    );
    const module = await executor.getModule('x', 'v1', 'boom.js');
    const logs: never[] = [];
    await expect(
      requestLogStore.run({ logs, startMs: Date.now(), dropped: 0 }, () => executor.invokeHandler(module, null)),
    ).rejects.toThrow('boom');
  });
});
