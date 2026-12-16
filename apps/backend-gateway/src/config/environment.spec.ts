import { validateEnvironment } from './environment';

const base = { DATABASE_URL: 'postgres://u:p@localhost:5432/db' } as Record<string, unknown>;

describe('环境变量校验', () => {
  it('缺 DATABASE_URL 时报错并指出这一项', () => {
    expect(() => validateEnvironment({ LOCAL_DEV_DIR: './apps' })).toThrow(/DATABASE_URL: 未配置/);
  });

  it('产物存储两个都没配时一次列出问题', () => {
    expect(() => validateEnvironment({ ...base })).toThrow(/OSS_BASE_URL \/ LOCAL_DEV_DIR: 需要配置其中一个/);
  });

  it('产物存储两个都配时 OSS 优先生效', () => {
    const env = { ...base, OSS_BASE_URL: 'https://oss.example.com', LOCAL_DEV_DIR: './apps' };
    const config = validateEnvironment(env);
    expect(config.storage).toEqual({ kind: 'oss', baseUrl: 'https://oss.example.com' });
  });

  it('合法配置走默认值', () => {
    const config = validateEnvironment({ ...base, LOCAL_DEV_DIR: './apps' });
    expect(config).toMatchObject({
      port: 3001,
      storage: { kind: 'local', dir: './apps' },
      handlerTimeoutMs: 10_000,
      fetchTimeoutMs: 10_000,
      manifestCacheMax: 500,
      moduleCacheMax: 1000,
      negativeCacheTtlMs: 5000,
      logLevel: 'info',
    });
  });

  it('OSS_BASE_URL 生效并去掉结尾斜杠', () => {
    const config = validateEnvironment({ ...base, OSS_BASE_URL: 'https://oss.example.com/' });
    expect(config.storage).toEqual({ kind: 'oss', baseUrl: 'https://oss.example.com' });
  });

  it('非法的数值默认值不通过', () => {
    expect(() => validateEnvironment({ ...base, LOCAL_DEV_DIR: './apps', HANDLER_TIMEOUT_MS: 'abc' })).toThrow(
      /HANDLER_TIMEOUT_MS/,
    );
    expect(() => validateEnvironment({ ...base, LOCAL_DEV_DIR: './apps', PORT: '0' })).toThrow(/PORT/);
  });

  it('BACKEND_DATABASE_URL 优先于 DATABASE_URL（本地开发指向开发业务库）', () => {
    const config = validateEnvironment({
      ...base,
      LOCAL_DEV_DIR: './apps',
      DATABASE_URL: 'postgres://u:p@localhost:5432/lightfish_platform',
      BACKEND_DATABASE_URL: 'postgres://u:p@localhost:5432/lightfish_data_dev',
    });
    expect(config.databaseUrl).toBe('postgres://u:p@localhost:5432/lightfish_data_dev');
  });

  it('REGISTRY_DATABASE_URL 单独指定注册表连接（三库拓扑）', () => {
    const config = validateEnvironment({
      ...base,
      LOCAL_DEV_DIR: './apps',
      REGISTRY_DATABASE_URL: 'postgres://u:p@localhost:5432/lightfish_platform',
      BACKEND_DATABASE_URL: 'postgres://u:p@localhost:5432/lightfish_data',
    });
    expect(config.registryDatabaseUrl).toBe('postgres://u:p@localhost:5432/lightfish_platform');
    expect(config.databaseUrl).toBe('postgres://u:p@localhost:5432/lightfish_data');
  });

  it('REGISTRY_DATABASE_URL 未设置时回落到业务库（单库形态）', () => {
    const config = validateEnvironment({ ...base, LOCAL_DEV_DIR: './apps' });
    expect(config.registryDatabaseUrl).toBe('postgres://u:p@localhost:5432/db');
  });

  it('.env 里留空的值当作没配置', () => {
    const config = validateEnvironment({ ...base, LOCAL_DEV_DIR: './apps', PORT: '  ' });
    expect(config.port).toBe(3001);
  });

  it('LOG_LEVEL 兼容前端网关的枚举：log / verbose 按别名处理', () => {
    expect(validateEnvironment({ ...base, LOCAL_DEV_DIR: './apps', LOG_LEVEL: 'log' }).logLevel).toBe('info');
    expect(validateEnvironment({ ...base, LOCAL_DEV_DIR: './apps', LOG_LEVEL: 'verbose' }).logLevel).toBe('debug');
  });

  it('负缓存允许显式为 0（关闭）', () => {
    const config = validateEnvironment({ ...base, LOCAL_DEV_DIR: './apps', NEGATIVE_CACHE_TTL_MS: '0' });
    expect(config.negativeCacheTtlMs).toBe(0);
  });

  it('TRACE_DIR 未配置时不落盘、保留天数走默认 30', () => {
    const config = validateEnvironment({ ...base, LOCAL_DEV_DIR: './apps' });
    expect(config.traceDir).toBeUndefined();
    expect(config.traceRetentionDays).toBe(30);
  });

  it('TRACE_DIR 配置即启用，TRACE_RETENTION_DAYS 可覆盖', () => {
    const config = validateEnvironment({
      ...base,
      LOCAL_DEV_DIR: './apps',
      TRACE_DIR: '/app/logs',
      TRACE_RETENTION_DAYS: '90',
    });
    expect(config.traceDir).toBe('/app/logs');
    expect(config.traceRetentionDays).toBe(90);
  });

  it('TRACE_RETENTION_DAYS 非法时报错指出这一项', () => {
    expect(() =>
      validateEnvironment({ ...base, LOCAL_DEV_DIR: './apps', TRACE_DIR: '/app/logs', TRACE_RETENTION_DAYS: '0' }),
    ).toThrow(/TRACE_RETENTION_DAYS/);
  });
});
