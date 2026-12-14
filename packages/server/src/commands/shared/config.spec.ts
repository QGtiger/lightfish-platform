import { afterEach, describe, expect, it } from 'vitest';
import { defineConfig, resolveDatabaseUrl } from './config';

const ENV_KEY = 'DATABASE_URL';
const saved = process.env[ENV_KEY];

afterEach(() => {
  if (saved === undefined) {
    delete process.env[ENV_KEY];
  } else {
    process.env[ENV_KEY] = saved;
  }
});

describe('resolveDatabaseUrl 的解析顺序', () => {
  it('配置文件显式声明优先于环境变量', () => {
    process.env[ENV_KEY] = 'postgres://from-env@localhost/db';
    expect(
      resolveDatabaseUrl({ apiDir: './server/router', appName: 'myapp', databaseUrl: 'postgres://from-config@localhost/db' }),
    ).toBe('postgres://from-config@localhost/db');
  });

  it('环境变量生效', () => {
    process.env[ENV_KEY] = 'postgres://from-env@localhost/db';
    expect(resolveDatabaseUrl({ apiDir: './server/router', appName: 'myapp' })).toBe(
      'postgres://from-env@localhost/db',
    );
  });

  it('两者都未设置时报错，且错误信息不含任何连接地址', () => {
    delete process.env[ENV_KEY];
    expect(() => resolveDatabaseUrl({ apiDir: './server/router', appName: 'myapp' })).toThrow(
      /数据库连接未配置/,
    );
    try {
      resolveDatabaseUrl({ apiDir: './server/router', appName: 'myapp' });
    } catch (error) {
      expect((error as Error).message).not.toMatch(/postgres:\/\//);
    }
  });

  it('defineConfig 走同一解析逻辑', () => {
    delete process.env[ENV_KEY];
    const config = defineConfig({
      appName: 'myapp',
      databaseUrl: 'postgres://from-config@localhost/db',
    });
    expect(config.dbCredentials.url).toBe('postgres://from-config@localhost/db');
    expect(config.schemaFilter).toEqual(['myapp']);
  });
});
