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

const ossKeys = {
  OSS_REGION: 'oss-cn-beijing',
  OSS_BUCKET: 'test-bucket',
  OSS_ACCESS_KEYID: 'test-ak',
  OSS_ACCESS_KEYSECRET: 'test-sk',
};

describe('上传相关的环境变量', () => {
  it('都是可选项：一个都不配也能启动，上传地址有效期默认 600 秒', () => {
    const env = validateEnvironment(valid);
    expect(env.UPLOAD_TOKEN).toBeUndefined();
    expect(env.UPLOAD_URL_TTL_SECONDS).toBe(600);
    expect(env.OSS_REGION).toBeUndefined();
  });

  it('配置了就原样读到', () => {
    const env = validateEnvironment({
      ...valid,
      ...ossKeys,
      UPLOAD_OSS_BASE_URL: 'https://cdn.example.com',
      UPLOAD_TOKEN: 'upload',
      UPLOAD_URL_TTL_SECONDS: '120',
    });
    expect(env.UPLOAD_TOKEN).toBe('upload');
    expect(env.UPLOAD_URL_TTL_SECONDS).toBe(120);
    expect(env.OSS_BUCKET).toBe('test-bucket');
    expect(env.UPLOAD_OSS_BASE_URL).toBe('https://cdn.example.com');
  });

  it('对象存储的密钥只填一部分时启动失败，并列出缺的那几项', () => {
    expect(() => validateEnvironment({ ...valid, OSS_REGION: 'oss-cn-beijing', OSS_BUCKET: 'test-bucket' })).toThrow(
      '对象存储配置不完整，缺少: OSS_ACCESS_KEYID, OSS_ACCESS_KEYSECRET（四项要么全配，要么全不配）',
    );
    expect(() =>
      validateEnvironment({
        ...valid,
        OSS_REGION: 'oss-cn-beijing',
        OSS_BUCKET: 'test-bucket',
        OSS_ACCESS_KEYID: 'test-ak',
      }),
    ).toThrow('对象存储配置不完整，缺少: OSS_ACCESS_KEYSECRET');
  });

  it('只配了公开基址不算配置了密钥，网关照常启动', () => {
    const env = validateEnvironment({ ...valid, UPLOAD_OSS_BASE_URL: 'https://cdn.example.com' });
    expect(env.UPLOAD_OSS_BASE_URL).toBe('https://cdn.example.com');
    expect(env.OSS_REGION).toBeUndefined();
  });

  it('对象存储配置里留空的值当作没配置', () => {
    const env = validateEnvironment({ ...valid, OSS_REGION: '', OSS_BUCKET: '   ' });
    expect(env.OSS_REGION).toBeUndefined();
    expect(env.OSS_BUCKET).toBeUndefined();
  });

  it('上传地址的有效期必须是不小于 1 的整数', () => {
    expect(() => validateEnvironment({ ...valid, UPLOAD_URL_TTL_SECONDS: '0' })).toThrow('UPLOAD_URL_TTL_SECONDS:');
    expect(() => validateEnvironment({ ...valid, UPLOAD_URL_TTL_SECONDS: 'abc' })).toThrow('UPLOAD_URL_TTL_SECONDS:');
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
