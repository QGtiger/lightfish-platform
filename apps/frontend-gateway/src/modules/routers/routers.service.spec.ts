import { Logger } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import type { AppEntity } from '@lightfish/platform-registry';
import { RoutersService } from './routers.service';

/** 一条最小的 app 记录，够生成快照用 */
const row = (id: string): AppEntity =>
  ({ id, enabled: true, currentVersion: 1, config: {}, headers: {}, versions: [] }) as unknown as AppEntity;

/** 一个由测试决定何时完成的查库 */
const deferred = () => {
  let resolve!: (rows: AppEntity[]) => void;
  const promise = new Promise<AppEntity[]>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

/** 假仓库只实现 update 和加载快照会用到的方法 */
const createService = (find: ReturnType<typeof vi.fn>) => {
  const apps = {
    find,
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    findOne: vi.fn().mockResolvedValue(row('demo')),
  };
  const service = new RoutersService(
    apps as unknown as Repository<AppEntity>,
    {} as DataSource,
  );
  return { service, apps };
};

const ids = async (service: RoutersService) => (await service.getSnapshot()).map((app) => app.id);

describe('RoutersService 的路由表快照', () => {
  it('写库之后不马上查库，下一次来取快照时才查一次', async () => {
    const find = vi.fn().mockResolvedValue([row('demo')]);
    const { service } = createService(find);
    await service.onApplicationBootstrap();
    expect(find).toHaveBeenCalledTimes(1);

    await service.update('demo', { enable: false });
    expect(find).toHaveBeenCalledTimes(1);

    await service.getSnapshot();
    expect(find).toHaveBeenCalledTimes(2);
    await service.getSnapshot();
    expect(find).toHaveBeenCalledTimes(2);
  });

  it('快照过期后并发来取，只查一次库', async () => {
    const pending = deferred();
    const find = vi.fn().mockResolvedValueOnce([]).mockImplementationOnce(() => pending.promise);
    const { service } = createService(find);
    await service.onApplicationBootstrap();
    await service.update('demo', { enable: false });

    const first = service.getSnapshot();
    const second = service.getSnapshot();
    pending.resolve([row('demo')]);

    expect((await first).map((app) => app.id)).toEqual(['demo']);
    expect((await second).map((app) => app.id)).toEqual(['demo']);
    expect(find).toHaveBeenCalledTimes(2);
  });

  it('来取快照时查库失败，就继续用旧的，下一次再试', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const find = vi
      .fn()
      .mockResolvedValueOnce([row('a')])
      .mockRejectedValueOnce(new Error('数据库连不上'))
      .mockResolvedValueOnce([row('a'), row('b')]);
    const { service } = createService(find);
    await service.onApplicationBootstrap();

    await service.update('a', { enable: false });
    expect(await ids(service)).toEqual(['a']);
    expect(error).toHaveBeenCalledTimes(1);

    expect(await ids(service)).toEqual(['a', 'b']);
    error.mockRestore();
  });

  it('加载期间又有人写库，这次加载的结果仍然算过期', async () => {
    const pending = deferred();
    const find = vi.fn().mockResolvedValueOnce([]).mockImplementationOnce(() => pending.promise);
    const { service } = createService(find);
    await service.onApplicationBootstrap();

    await service.update('demo', { enable: false });
    const loading = service.getSnapshot(); // 开始查库
    await service.update('demo', { enable: true }); // 查库期间又写了一次
    pending.resolve([]);
    await loading;

    await service.getSnapshot();
    expect(find).toHaveBeenCalledTimes(3);
  });

  it('启动时加载失败，启动就失败', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { service } = createService(vi.fn().mockRejectedValue(new Error('数据库连不上')));
    await expect(service.onApplicationBootstrap()).rejects.toThrow('数据库连不上');
  });
});
