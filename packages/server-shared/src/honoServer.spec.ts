import { describe, expect, it } from 'vitest';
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
