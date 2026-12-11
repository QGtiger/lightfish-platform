import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type QueryDeepPartialEntity, type Repository } from 'typeorm';
import { AppEntity } from './entities/app.entity';
import { AppVersionEntity } from './entities/app-version.entity';
import type {
  DeployAppDto,
  RouterAppEntryDto,
  RoutersDocumentDto,
  UpdateAppDto,
} from './routers.dto';
import { DEFAULT_ROUTERS_DOC_VERSION, type RouterApp, type RouteAppSnapshot } from './routers.types';

/** 带上发布历史的 app 查询，按创建先后、发布先后排序 */
const WITH_VERSIONS = {
  relations: { versions: true },
  order: { createdAt: 'ASC' as const, id: 'ASC' as const, versions: { id: 'ASC' as const } },
};

/** jsonb 列的值在 insert / update 里类型很绕，实际是原样写入，这里统一转一下 */
const jsonb = <T extends object>(value: T) => value as QueryDeepPartialEntity<T>;

/** 解析不了的时间返回 null */
const parseDate = (value: string): Date | null => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** 空串当作「没绑定」，存成 null */
const optionalText = (value: string | undefined): string | null => (value?.trim() ? value : null);

/** 唯一约束冲突时由数据库抛出的错误码 */
const UNIQUE_VIOLATION = '23505';

/**
 * 应用接入配置（routers）。
 * 页面入口读内存里的路由表快照；管理接口写库时只把快照标记为过期，
 * 等页面入口下一次来取时再重新查库加载。
 * 路由表只由本进程的管理接口修改，所以除启动时加载一次外，不需要定时刷新。
 */
@Injectable()
export class RoutersService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RoutersService.name);
  private snapshot: RouteAppSnapshot[] = [];
  /** 一共写过几次库。快照记着它是在第几次写库之后加载的，对不上就说明过期了 */
  private writeCount = 0;
  private loadedWriteCount = 0;
  /** 正在进行的加载，并发时共用同一个 */
  private loading: Promise<void> | null = null;

  constructor(
    @InjectRepository(AppEntity)
    private readonly apps: Repository<AppEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // 首次加载失败就让启动失败，不带空路由表对外服务
    await this.reload();
  }

  /**
   * 页面入口用的路由表快照。写库之后的第一次会重新查库；
   * 查库失败就继续用旧的，下次再来取时会重试。
   */
  async getSnapshot(): Promise<RouteAppSnapshot[]> {
    if (this.loadedWriteCount !== this.writeCount) {
      try {
        await this.reload();
      } catch {
        // 错误已经在 reload 里记过日志
      }
    }
    return this.snapshot;
  }

  /** 重新查库加载快照。并发调用只会真正查一次。 */
  reload(): Promise<void> {
    if (!this.loading) {
      // 记下发起加载时的写库次数：加载期间又有人写库的话，这次加载的结果仍然算过期
      const writeCount = this.writeCount;
      this.loading = this.loadSnapshot()
        .then((rows) => {
          this.snapshot = rows;
          this.loadedWriteCount = writeCount;
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.error(`加载路由表失败：${message}`);
          throw error;
        })
        .finally(() => {
          this.loading = null;
        });
    }
    return this.loading;
  }

  /** 整份应用接入配置 */
  async getDocument() {
    const apps = await this.apps.find(WITH_VERSIONS);
    return {
      version: DEFAULT_ROUTERS_DOC_VERSION,
      apps: apps.map((app) => this.toRouterApp(app)),
    };
  }

  /** 按 id 查询单个 app，不存在则 404 */
  async getApp(id: string): Promise<RouterApp> {
    const app = await this.apps.findOne({ ...WITH_VERSIONS, where: { id } });
    if (!app) {
      throw new NotFoundException(`未找到 app: ${id}`);
    }
    return this.toRouterApp(app);
  }

  /**
   * 发布：没有这个 id 则新建 app（domain、path、enable、config 只在新建时生效），
   * 已有则追加一个版本并把指针移过去。
   */
  async deploy(body: DeployAppDto): Promise<RouterApp> {
    const { id, version, ossIndexUrl } = body;
    await this.dataSource
      .transaction(async (manager) => {
        const apps = manager.getRepository(AppEntity);
        const appVersions = manager.getRepository(AppVersionEntity);

        const existing = await apps.findOne({
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!existing) {
          await apps.insert({
            id,
            domain: optionalText(body.domain),
            path: optionalText(body.path),
            enabled: body.enable ?? true,
            config: jsonb(body.config ?? {}),
            currentVersion: version,
          });
        }

        const duplicated = await appVersions.exists({
          where: { app: { id }, version },
        });
        if (duplicated) {
          throw new BadRequestException(`版本号已存在，禁止重复发布: ${version}`);
        }
        const note = existing ? body.note : (body.note ?? 'initial');
        await appVersions.insert({
          app: { id },
          version,
          ossIndexUrl,
          ...(note ? { note } : {}),
        });
        await apps.update({ id }, { currentVersion: version });
      })
      .catch((error: unknown) => {
        throw translateConflict(error, version);
      });

    this.markSnapshotStale();
    return this.getApp(id);
  }

  /** 局部更新，只改传了的字段 */
  async update(id: string, body: Omit<UpdateAppDto, 'id'>): Promise<RouterApp> {
    const patch: QueryDeepPartialEntity<AppEntity> = {};
    if (body.domain !== undefined) patch.domain = optionalText(body.domain);
    if (body.path !== undefined) patch.path = optionalText(body.path);
    if (body.enable !== undefined) patch.enabled = body.enable;
    if (body.config !== undefined) patch.config = jsonb(body.config);
    if (body.headers !== undefined) patch.headers = jsonb(body.headers);

    if (Object.keys(patch).length > 0) {
      const result = await this.apps.update({ id }, patch);
      if (!result.affected) {
        throw new NotFoundException(`未找到 app: ${id}`);
      }
      this.markSnapshotStale();
    }
    return this.getApp(id);
  }

  /** 回滚：只把指针移到发布历史里的某个版本，不追加记录 */
  async rollback(id: string, version: number): Promise<RouterApp> {
    await this.dataSource.transaction(async (manager) => {
      const apps = manager.getRepository(AppEntity);
      const app = await apps.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!app) {
        throw new NotFoundException(`未找到 app: ${id}`);
      }
      const published = await manager.getRepository(AppVersionEntity).exists({
        where: { app: { id }, version },
      });
      if (!published) {
        throw new NotFoundException(`发布历史中无此版本: ${version}`);
      }
      await apps.update({ id }, { currentVersion: version });
    });

    this.markSnapshotStale();
    return this.getApp(id);
  }

  /** 删除 app，发布历史随外键级联删除 */
  async remove(id: string): Promise<void> {
    const result = await this.apps.delete({ id });
    if (!result.affected) {
      throw new NotFoundException(`未找到 app: ${id}`);
    }
    this.markSnapshotStale();
  }

  /** 用一份完整的文档覆盖所有 app，传入的顺序就是保存的顺序 */
  async replaceDocument(doc: RoutersDocumentDto): Promise<{ version: string; apps: RouterApp[] }> {
    const seen = new Set<string>();
    for (const app of doc.apps) {
      if (seen.has(app.id)) {
        throw new BadRequestException(`重复的 app id: ${app.id}`);
      }
      seen.add(app.id);
    }

    await this.dataSource.transaction(async (manager) => {
      const apps = manager.getRepository(AppEntity);
      const appVersions = manager.getRepository(AppVersionEntity);
      // 清空整张表，发布记录随外键级联删除。
      // Repository.delete 不接受空条件，clear 在 Postgres 上是不带 CASCADE 的 TRUNCATE，都不行
      await manager.createQueryBuilder().delete().from(AppEntity).execute();
      const base = Date.now();
      for (const [index, entry] of doc.apps.entries()) {
        const createdAt = new Date(base + index);
        await apps.insert({
          id: entry.id,
          domain: optionalText(entry.domain),
          path: optionalText(entry.path),
          enabled: entry.enable,
          config: jsonb(entry.config ?? {}),
          headers: jsonb(entry.headers ?? {}),
          currentVersion: entry.currentVersion,
          createdAt,
        });
        // 当前指针必须对应一条发布记录；调用方没给的话按 app 级地址补一条
        const records = entry.publishList.some((p) => p.version === entry.currentVersion)
          ? entry.publishList
          : [
              {
                version: entry.currentVersion,
                ossIndexUrl: entry.ossIndexUrl,
                publishedAt: createdAt.toISOString(),
              },
              ...entry.publishList,
            ];
        await appVersions.insert(
          records.map((record) => ({
            app: { id: entry.id },
            version: record.version,
            ossIndexUrl: record.ossIndexUrl,
            ...(record.note ? { note: record.note } : {}),
            createdAt: parseDate(record.publishedAt) ?? createdAt,
          })),
        );
      }
    });

    this.markSnapshotStale();
    return this.getDocument();
  }

  /** 写库之后调用。不在这里查库，等页面入口下次取快照时再加载 */
  private markSnapshotStale(): void {
    this.writeCount += 1;
  }

  private async loadSnapshot(): Promise<RouteAppSnapshot[]> {
    const apps = await this.apps.find({ relations: { versions: true } });
    return apps.map((app) => {
      const current = app.versions.find((v) => v.version === app.currentVersion);
      return {
        id: app.id,
        ...(app.domain ? { domain: app.domain } : {}),
        ...(app.path ? { path: app.path } : {}),
        enabled: app.enabled,
        currentVersion: app.currentVersion,
        ossIndexUrl: current?.ossIndexUrl ?? '',
        config: app.config ?? {},
        headers: app.headers ?? {},
      };
    });
  }

  private toRouterApp(app: AppEntity): RouterApp {
    const versions = [...app.versions].sort((a, b) => a.id - b.id);
    // app 级的 ossIndexUrl 永远跟着当前指针
    const current = versions.find((v) => v.version === app.currentVersion) ?? versions.at(-1);
    return {
      id: app.id,
      ...(app.domain ? { domain: app.domain } : {}),
      ...(app.path ? { path: app.path } : {}),
      enable: app.enabled,
      ...(Object.keys(app.config).length ? { config: app.config } : {}),
      ...(Object.keys(app.headers).length ? { headers: app.headers } : {}),
      currentVersion: app.currentVersion,
      ossIndexUrl: current?.ossIndexUrl ?? '',
      publishList: versions.map((version) => ({
        version: version.version,
        ossIndexUrl: version.ossIndexUrl,
        publishedAt: version.createdAt.toISOString(),
        ...(version.note ? { note: version.note } : {}),
      })),
    };
  }
}

/** 先查后插挡不住并发发布同一个版本，由唯一约束兜底，这里转成同样的提示 */
function translateConflict(error: unknown, version: number): unknown {
  const { code, constraint } = (error ?? {}) as { code?: string; constraint?: string };
  if (code !== UNIQUE_VIOLATION) {
    return error;
  }
  return constraint?.startsWith('app_versions')
    ? new BadRequestException(`版本号已存在，禁止重复发布: ${version}`)
    : new BadRequestException('这个 app 刚被别的发布创建了，请重试');
}
