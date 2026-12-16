import { describe, expect, it, vi } from 'vitest';
import { buildHonoApp } from './honoServer';

const executor = async () => ({ echo: true });
const noopClose = async () => undefined;

describe('buildHonoApp 的 CORS 配置', () => {
  it('默认 origin 为 *（保持既有行为）', async () => {
    const { app, close } = await buildHonoApp({ databaseUrl: '', dynamicRouteExecutor: executor });
    try {
      const res = await app.request('/api/myapp/latest/x', { headers: { Origin: 'https://app.example.com' } });
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
    } finally {
      await close();
    }
  });

  it('自定义 origin 生效', async () => {
    const { app, close } = await buildHonoApp({
      databaseUrl: '',
      cors: { origin: 'https://app.example.com' },
      dynamicRouteExecutor: executor,
    });
    try {
      const res = await app.request('/api/myapp/latest/x', { headers: { Origin: 'https://app.example.com' } });
      expect(res.headers.get('access-control-allow-origin')).toBe('https://app.example.com');
    } finally {
      await close();
    }
  });
});

describe('buildHonoApp 的 /api 解析校验', () => {
  const build = () =>
    buildHonoApp({
      databaseUrl: '',
      dynamicRouteExecutor: async (_c, requestPath, { appName, version }) => ({
        requestPath,
        appName,
        version,
      }),
    });

  it('非法 appName 返回 code 400', async () => {
    const { app, close } = await build();
    try {
      const res = await app.request('/api/bad$name/latest/x');
      const body = (await res.json()) as any;
      expect(res.status).toBe(200);
      expect(body.success).toBe(false);
      expect(body.code).toBe(400);
    } finally {
      await close();
    }
  });

  it('非法 version 返回 code 400', async () => {
    const { app, close } = await build();
    try {
      const res = await app.request('/api/myapp/2026abc/x');
      expect(((await res.json()) as any).code).toBe(400);
    } finally {
      await close();
    }
  });

  it('合法请求进入执行器', async () => {
    const { app, close } = await build();
    try {
      const res = await app.request('/api/myapp/latest/users/42');
      const body = (await res.json()) as any;
      expect(body.success).toBe(true);
      expect(body.data).toMatchObject({ requestPath: '/users/42', appName: 'myapp', version: 'latest' });
    } finally {
      await close();
    }
  });
});

describe('buildHonoApp 的连接池外露', () => {
  it('未配置数据库时 pool 为 null', async () => {
    const built = await buildHonoApp({ databaseUrl: '', dynamicRouteExecutor: executor });
    try {
      expect(built.pool).toBeNull();
    } finally {
      await built.close();
    }
  });

  it('配置了数据库时 pool 存在（需要真实 PostgreSQL，未配置则跳过）', { skip: !process.env.DATABASE_URL }, async () => {
    const built = await buildHonoApp({ databaseUrl: process.env.DATABASE_URL!, dynamicRouteExecutor: executor });
    try {
      expect(built.pool).not.toBeNull();
    } finally {
      await built.close();
    }
  });
});

describe('buildHonoApp 的日志注入', () => {
  const makeLogger = () => {
    const errors: string[] = [];
    const warns: string[] = [];
    const infos: string[] = [];
    const logger = {
      error: (m: string) => errors.push(m),
      warn: (m: string) => warns.push(m),
      info: (m: string) => infos.push(m),
    };
    return { logger, errors, warns, infos };
  };

  it('注入 logger 后 onError 走 logger，只含 message 不含堆栈', async () => {
    const { logger, errors } = makeLogger();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let built: Awaited<ReturnType<typeof buildHonoApp>> | undefined;
    try {
      built = await buildHonoApp({
        databaseUrl: '',
        logger,
        dynamicRouteExecutor: async () => {
          throw new Error('boom with postgres://user:secret');
        },
      });
      const res = await built.app.request('/api/myapp/latest/x');
      expect(((await res.json()) as any).code).toBe(500);
      expect(errors.join('\n')).toContain('[API ERROR] boom with postgres://user:secret');
      // 堆栈不进骨架日志（细节由执行层的请求 trace 保管）
      expect(errors.join('\n')).not.toContain('    at ');
      expect(consoleSpy).not.toHaveBeenCalled();
    } finally {
      await built?.close();
      consoleSpy.mockRestore();
    }
  });

  it('未注入 logger 时回落 console（保持既有行为）', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let built: Awaited<ReturnType<typeof buildHonoApp>> | undefined;
    try {
      built = await buildHonoApp({
        databaseUrl: '',
        dynamicRouteExecutor: async () => {
          throw new Error('boom');
        },
      });
      await built.app.request('/api/myapp/latest/x');
      expect(consoleSpy).toHaveBeenCalled();
    } finally {
      await built?.close();
      consoleSpy.mockRestore();
    }
  });

  it('非法 appName 的 400 也走注入的 logger', async () => {
    const { logger, errors } = makeLogger();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let built: Awaited<ReturnType<typeof buildHonoApp>> | undefined;
    try {
      built = await buildHonoApp({ databaseUrl: '', logger, dynamicRouteExecutor: executor });
      const res = await built.app.request('/api/bad$name/latest/x');
      expect(((await res.json()) as any).code).toBe(400);
      expect(errors.join('\n')).toContain('[API ERROR] invalid appName or version');
      expect(consoleSpy).not.toHaveBeenCalled();
    } finally {
      await built?.close();
      consoleSpy.mockRestore();
    }
  });
});
