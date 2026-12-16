import { toNestLogLevels, validateEnvironment } from './environment';

const valid = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/db',
  ADMIN_TOKEN: 'secret',
};

describe('validateEnvironment', () => {
  it('必填项齐全时通过，可选项走默认值', () => {
    const env = validateEnvironment(valid);
    expect(env).toBeInstanceOf(Object);
    expect(env.PORT).toBe(3000);
    expect(env.HTML_CACHE_MAX).toBe(200);
    expect(env.FETCH_TIMEOUT_MS).toBe(10_000);
    expect(env.LOG_LEVEL).toBe('log');
  });

  it('数字类的变量从字符串自动转成数字', () => {
    const env = validateEnvironment({ ...valid, PORT: '8080', HTML_CACHE_MAX: '0' });
    expect(env.PORT).toBe(8080);
    expect(env.HTML_CACHE_MAX).toBe(0);
  });

  it('.env 里留空的值当作没配置，走默认值', () => {
    const env = validateEnvironment({ ...valid, PORT: '', LOG_LEVEL: '   ' });
    expect(env.PORT).toBe(3000);
    expect(env.LOG_LEVEL).toBe('log');
  });

  it('缺少必填项时抛错，并一次列出所有缺失的变量', () => {
    expect(() => validateEnvironment({ DATABASE_URL: valid.DATABASE_URL })).toThrow(
      '环境变量校验失败，请检查 .env：\n  - ADMIN_TOKEN: 未配置',
    );
    expect(() => validateEnvironment({})).toThrow(
      '  - DATABASE_URL: 未配置\n  - ADMIN_TOKEN: 未配置',
    );
  });

  it('值不合法时抛错，并指出是哪个变量', () => {
    expect(() => validateEnvironment({ ...valid, PORT: '0' })).toThrow('PORT:');
    expect(() => validateEnvironment({ ...valid, PORT: 'abc' })).toThrow('PORT:');
    expect(() => validateEnvironment({ ...valid, FETCH_TIMEOUT_MS: '-1' })).toThrow('FETCH_TIMEOUT_MS:');
    expect(() => validateEnvironment({ ...valid, LOG_LEVEL: 'verbose2' })).toThrow(
      'LOG_LEVEL must be one of the following values: error, warn, log, verbose, debug',
    );
    expect(() => validateEnvironment({ ...valid, ADMIN_TOKEN: '' })).toThrow('ADMIN_TOKEN: 未配置');
  });

  it('不认识的变量不影响校验', () => {
    expect(() => validateEnvironment({ ...valid, SOMETHING_ELSE: 'x' })).not.toThrow();
  });
});

describe('toNestLogLevels', () => {
  it('展开成「到这一级为止」的列表', () => {
    expect(toNestLogLevels('error')).toEqual(['error']);
    expect(toNestLogLevels('log')).toEqual(['error', 'warn', 'log']);
    expect(toNestLogLevels('debug')).toEqual(['error', 'warn', 'log', 'verbose', 'debug']);
  });
});

describe("SERVER_API", () => {
  it("未配置时用兜底值 api.lightfish.top", () => {
    const env = validateEnvironment({
      DATABASE_URL: "postgres://u:p@localhost:5432/db",
      ADMIN_TOKEN: "tok",
    });
    expect(env.SERVER_API).toBe("https://api.lightfish.top");
  });

  it("显式配置时覆盖兜底值", () => {
    const env = validateEnvironment({
      DATABASE_URL: "postgres://u:p@localhost:5432/db",
      ADMIN_TOKEN: "tok",
      SERVER_API: "https://staging-api.example.com",
    });
    expect(env.SERVER_API).toBe("https://staging-api.example.com");
  });
});
