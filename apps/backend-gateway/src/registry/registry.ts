import { DataSource, type DataSourceOptions } from 'typeorm';
import { AppEntity, typeormOptions } from '@lightfish/platform-registry';
import type { Logger } from '../trace/logger';

/** 应用接入配置里的最小信息：app id -> 当前版本（字符串，即 URL 上的版本段） */
export interface RegistryLookup {
  /** 应用不存在或已停用返回 undefined */
  lookup(appName: string): Promise<string | undefined>;
  /** 是否完成过一次成功加载（就绪探针用它） */
  isReady(): boolean;
  /** 数据库连通性探测，2 秒内不返回视为失败 */
  probe(): Promise<boolean>;
  /** 释放连接 */
  destroy(): Promise<void>;
}

const PROBE_TIMEOUT_MS = 2_000;

/**
 * 应用接入配置的只读视图：整张启用的 app 表缓存在内存里。
 * - TTL 过期后由下一个请求触发重载；查库失败时继续用旧数据（从未加载成功过则向上抛）
 * - 并发重载合并为一次查询
 * - 表结构归 frontend-gateway 管，这里 migrationsRun: false，只读
 */
export class AppRegistry implements RegistryLookup {
  /** 只含启用的 app。null 表示还没成功加载过 */
  private enabledVersions: Map<string, string> | null = null;
  private loadedAt = 0;
  private loading: Promise<void> | null = null;
  // 字段初始化器跑在构造参数赋值之前，这里只能在构造函数体里取仓库
  private readonly repo: ReturnType<DataSource['getRepository']>;

  constructor(
    private readonly dataSource: DataSource,
    private readonly ttlMs: number,
    private readonly logger: Logger,
  ) {
    this.repo = dataSource.getRepository(AppEntity);
  }

  /** 建只读 DataSource 并连接。迁移归 frontend-gateway 跑，这里绝不执行 */
  static async create(databaseUrl: string, ttlMs: number, logger: Logger): Promise<AppRegistry> {
    const options = {
      ...typeormOptions(databaseUrl),
      migrationsRun: false,
      poolSize: 2,
      extra: { statement_timeout: 15_000 },
    } as DataSourceOptions;
    const dataSource = new DataSource(options);
    await dataSource.initialize();
    return new AppRegistry(dataSource, ttlMs, logger);
  }

  async lookup(appName: string): Promise<string | undefined> {
    if (Date.now() - this.loadedAt >= this.ttlMs) {
      await this.reload();
    }
    return this.enabledVersions?.get(appName);
  }

  isReady(): boolean {
    return this.enabledVersions !== null;
  }

  async probe(): Promise<boolean> {
    let ok = false;
    try {
      ok = await Promise.race([
        this.dataSource.query('SELECT 1').then(
          () => true,
          () => false,
        ),
        new Promise<false>((resolve) => {
          setTimeout(() => resolve(false), PROBE_TIMEOUT_MS).unref();
        }),
      ]);
    } catch {
      ok = false;
    }
    return ok;
  }

  async destroy(): Promise<void> {
    if (this.dataSource.isInitialized) {
      await this.dataSource.destroy();
    }
  }

  /** 启动时后台预热，失败只记日志，不挡启动 */
  warmUp(): void {
    void this.reload().catch(() => undefined);
  }

  /**
   * 过期或首次加载。失败时：已有旧数据 → 记日志继续用；没有 → 向上抛（请求报 5xx，下次请求立刻重试）。
   * 成功（或失败但有旧数据）都按一个 TTL 再试；从没成功过则下次请求立刻重试。
   */
  private reload(): Promise<void> {
    if (!this.loading) {
      this.loading = this.load()
        .then((rows) => {
          this.enabledVersions = rows;
          this.loadedAt = Date.now();
        })
        .catch((error: unknown) => {
          const reason = error instanceof Error ? error.message : String(error);
          if (!this.enabledVersions) {
            this.logger.error(`加载应用接入配置失败：${reason}`);
            throw error;
          }
          this.logger.warn(`刷新应用接入配置失败，继续用旧数据：${reason}`);
        })
        .finally(() => {
          this.loading = null;
        });
    }
    return this.loading;
  }

  private async load(): Promise<Map<string, string>> {
    const rows = await this.repo.find({
      where: { enabled: true },
      select: { id: true, currentVersion: true },
    });
    return new Map(rows.map((row) => [row.id, String(row.currentVersion)]));
  }
}
