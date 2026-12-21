import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AppModule } from '../src/app.module';
import { createUploadService, UploadService } from '../src/modules/common/upload.service';
import { RoutersService } from '../src/modules/routers/routers.service';
import { clearTables } from './test-database';

/** e2e-env.ts 里设置的测试令牌 */
const TOKEN = 'test-token';
const UPLOAD_TOKEN = 'upload-token';

/** 令牌不通过时的统一响应（HTTP 状态码仍然是 200） */
const DENIED = { success: false, code: 401, message: '无效的管理令牌' };

/** 管理接口成功时的 HTTP 状态码：POST 是 201（Nest 的默认值），GET 是 200 */
const OK = { post: 201, get: 200 };

/** 错误页正文里的一段，用来确认返回的是网关自己的错误页 */
const errorPage = (status: number, title: string) => `<h1>${status} ${title}</h1>`;

describe('前端网关 (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  /** 假的静态站点：按路径返回预先登记的页面，相当于 OSS 上的 index.html */
  let upstream: Server;
  let upstreamUrl: (name: string) => string;
  const pages = new Map<string, { status: number; body: string }>();

  /** 登记一个页面，返回它的地址 */
  const page = (name: string, body: string, status = 200): string => {
    pages.set(`/${name}`, { status, body });
    return upstreamUrl(name);
  };

  /** 管理接口：路径都以 /routers/ 开头，默认带令牌 */
  const admin = (method: 'get' | 'post', path: string, token: string = TOKEN) =>
    request(app.getHttpServer())[method](`/routers/${path}`).auth(token, { type: 'bearer' });

  /** 页面入口：带 Host 头的 GET 请求，不带令牌 */
  const visit = (path: string, host: string) =>
    request(app.getHttpServer()).get(path).set('Host', host);

  const deploy = (body: Record<string, unknown>) =>
    admin('post', 'app/deploy').send(body).expect(OK.post);

  beforeAll(async () => {
    upstream = createServer((req, res) => {
      const registered = pages.get(req.url ?? '');
      if (!registered) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(registered.status, { 'content-type': 'text/html' }).end(registered.body);
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    upstreamUrl = (name) => `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/${name}`;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useLogger(['error']);
    await app.init();
    dataSource = moduleRef.get(DataSource);
  });

  beforeEach(async () => {
    pages.clear();
    await clearTables(dataSource);
    // 直接清表不会让快照过期，这里强制重新加载一次
    await app.get(RoutersService).reload();
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  });

  describe('管理接口 /routers/*', () => {
    it('不带令牌或令牌不对时拒绝，HTTP 状态码仍然是 200', async () => {
      await request(app.getHttpServer()).get('/routers/document/read').expect(200, DENIED);
      await admin('get', 'document/read', 'wrong-token').expect(200, DENIED);
    });

    it('令牌只认请求头：放在查询参数里不生效', async () => {
      await request(app.getHttpServer())
        .get('/routers/document/read')
        .query({ token: TOKEN })
        .expect(200, DENIED);
    });

    it('上传令牌不能调管理接口，也不会产生发布', async () => {
      const ossIndexUrl = page('a-0', '<head></head>');
      const { body } = await admin('post', 'app/deploy', UPLOAD_TOKEN)
        .send({ id: 'demo', version: 1, ossIndexUrl })
        .expect(200);
      expect(body).toEqual(DENIED);
      await admin('post', 'app/get').send({ id: 'demo' }).expect(200, {
        success: false,
        code: 404,
        message: '未找到 app: demo',
      });
    });

    it('带对的令牌才能读', async () => {
      await admin('get', 'document/read').expect(OK.get, {
        success: true,
        data: { version: '1', apps: [] },
        code: 200,
      });
    });

    it('第一次发布会新建 app，没写备注时记为 initial', async () => {
      const ossIndexUrl = page('a-1', '<head></head>');
      const { body } = await deploy({
        id: 'demo',
        version: 20261211000001,
        ossIndexUrl,
        domain: 'demo.test',
        config: { API_URL: 'https://api.test' },
      });
      expect(body).toEqual({
        success: true,
        code: 200,
        data: {
          id: 'demo',
          domain: 'demo.test',
          enable: true,
          config: { API_URL: 'https://api.test' },
          currentVersion: 20261211000001,
          ossIndexUrl,
          publishList: [{ version: 20261211000001, ossIndexUrl, publishedAt: expect.any(String), note: 'initial' }],
        },
      });
    });

    it('再次发布是追加版本，指针移到新版本，新建时填的字段不变', async () => {
      await deploy({ id: 'demo', version: 1, ossIndexUrl: page('b-1', 'v1'), domain: 'demo.test' });
      const ossIndexUrl = page('b-2', 'v2');
      const { body } = await deploy({
        id: 'demo',
        version: 2,
        ossIndexUrl,
        domain: 'other.test',
        enable: false,
        note: 'second',
      });
      expect(body.data).toMatchObject({ domain: 'demo.test', enable: true, currentVersion: 2, ossIndexUrl });
      expect(body.data.publishList.map((item: { version: number }) => item.version)).toEqual([1, 2]);
    });

    it('版本号重复时拒绝，发布历史不会多出记录', async () => {
      const ossIndexUrl = page('c-1', '<head></head>');
      await deploy({ id: 'demo', version: 1, ossIndexUrl });
      const { body } = await admin('post', 'app/deploy')
        .send({ id: 'demo', version: 1, ossIndexUrl })
        .expect(200);
      expect(body).toMatchObject({ success: false, code: 400, message: '版本号已存在，禁止重复发布: 1' });
      const { body: read } = await admin('post', 'app/get').send({ id: 'demo' }).expect(OK.post);
      expect(read.data.publishList).toHaveLength(1);
    });

    it('参数不合法时拒绝，并指出原因', async () => {
      const { body } = await admin('post', 'app/deploy')
        .send({ id: 'demo', ossIndexUrl: 'https://x.test/index.html' })
        .expect(200);
      expect(body).toMatchObject({ success: false, code: 400 });
      expect(body.message).toContain('version');
    });

    it('app/get 查不到时返回 404', async () => {
      await admin('post', 'app/get').send({ id: 'nope' }).expect(200, {
        success: false,
        code: 404,
        message: '未找到 app: nope',
      });
    });

    it('document/read 按创建顺序返回全部 app，版本号是数字', async () => {
      await deploy({ id: 'a', version: 1, ossIndexUrl: page('d-a', 'a') });
      await deploy({ id: 'b', version: 2, ossIndexUrl: page('d-b', 'b') });
      const { body } = await admin('get', 'document/read').expect(OK.get);
      expect(body.data.version).toBe('1');
      expect(body.data.apps.map((item: { id: string }) => item.id)).toEqual(['a', 'b']);
      expect(body.data.apps[1].currentVersion).toBe(2);
    });

    it('app/update 只改传了的字段，并返回更新后的 app', async () => {
      await deploy({ id: 'demo', version: 1, ossIndexUrl: page('e-1', 'v1'), domain: 'demo.test' });
      const { body } = await admin('post', 'app/update')
        .send({ id: 'demo', config: { API_URL: 'https://new.test' }, headers: { 'x-app': 'demo' }, enable: false })
        .expect(OK.post);
      expect(body.data).toMatchObject({
        domain: 'demo.test',
        enable: false,
        config: { API_URL: 'https://new.test' },
        headers: { 'x-app': 'demo' },
      });
    });

    it('app/update 把域名或路径传成空串表示解绑', async () => {
      await deploy({ id: 'demo', version: 1, ossIndexUrl: page('e-2', 'v1'), domain: 'demo.test', path: '/app' });
      const { body } = await admin('post', 'app/update')
        .send({ id: 'demo', domain: '', path: '' })
        .expect(OK.post);
      expect(body.data).not.toHaveProperty('domain');
      expect(body.data).not.toHaveProperty('path');
    });

    it('app/update 和 app/remove 找不到 app 时返回 404', async () => {
      const notFound = { success: false, code: 404, message: '未找到 app: nope' };
      await admin('post', 'app/update').send({ id: 'nope', enable: false }).expect(200, notFound);
      await admin('post', 'app/remove').send({ id: 'nope' }).expect(200, notFound);
    });

    it('app/rollback 把指针移到发布历史里的某个版本，不追加记录', async () => {
      const v1 = page('f-1', 'v1');
      await deploy({ id: 'demo', version: 1, ossIndexUrl: v1 });
      await deploy({ id: 'demo', version: 2, ossIndexUrl: page('f-2', 'v2') });
      const { body } = await admin('post', 'app/rollback')
        .send({ id: 'demo', version: 1 })
        .expect(OK.post);
      expect(body.data.currentVersion).toBe(1);
      expect(body.data.ossIndexUrl).toBe(v1);
      expect(body.data.publishList).toHaveLength(2);
    });

    it('app/rollback 到没发布过的版本，或 app 不存在时返回 404', async () => {
      await deploy({ id: 'demo', version: 1, ossIndexUrl: page('f-3', 'v1') });
      await admin('post', 'app/rollback')
        .send({ id: 'demo', version: 9 })
        .expect(200, { success: false, code: 404, message: '发布历史中无此版本: 9' });
      await admin('post', 'app/rollback')
        .send({ id: 'nope', version: 1 })
        .expect(200, { success: false, code: 404, message: '未找到 app: nope' });
    });

    it('app/remove 删除后查不到，发布历史也一并删掉', async () => {
      const ossIndexUrl = page('g-1', 'v1');
      await deploy({ id: 'demo', version: 1, ossIndexUrl });
      await admin('post', 'app/remove').send({ id: 'demo' }).expect(OK.post, {
        success: true,
        data: { ok: true },
        code: 200,
      });
      await admin('post', 'app/get').send({ id: 'demo' }).expect(200, {
        success: false,
        code: 404,
        message: '未找到 app: demo',
      });
      // 同一个版本号能重新发布，说明历史真的没了
      const { body } = await deploy({ id: 'demo', version: 1, ossIndexUrl });
      expect(body.success).toBe(true);
    });

    describe('document/replace', () => {
      const PUBLISHED_AT = '2026-12-11T00:00:00.000Z';
      const entry = (id: string, version: number, ossIndexUrl: string) => ({
        id,
        enable: true,
        currentVersion: version,
        ossIndexUrl,
        publishList: [{ version, ossIndexUrl, publishedAt: PUBLISHED_AT }],
      });

      it('用传入的文档替换全部 app，顺序保持', async () => {
        await deploy({ id: 'old', version: 1, ossIndexUrl: page('h-0', 'old') });
        const first = entry('first', 1, page('h-1', 'first'));
        const second = entry('second', 2, page('h-2', 'second'));
        const { body } = await admin('post', 'document/replace')
          .send({ version: '1', apps: [first, second] })
          .expect(OK.post);
        expect(body.data.version).toBe('1');
        expect(body.data.apps.map((item: { id: string }) => item.id)).toEqual(['first', 'second']);
        expect(body.data.apps[1]).toMatchObject({ currentVersion: 2, enable: true });
        await admin('post', 'app/get').send({ id: 'old' }).expect(200, {
          success: false,
          code: 404,
          message: '未找到 app: old',
        });
      });

      it('当前指针在发布记录里找不到时，按 app 级地址补一条', async () => {
        const ossIndexUrl = page('h-3', 'v1');
        const { body } = await admin('post', 'document/replace')
          .send({
            version: '1',
            apps: [
              {
                id: 'demo',
                enable: true,
                currentVersion: 2,
                ossIndexUrl,
                publishList: [{ version: 1, ossIndexUrl, publishedAt: PUBLISHED_AT }],
              },
            ],
          })
          .expect(OK.post);
        expect(body.data.apps[0].currentVersion).toBe(2);
        expect(body.data.apps[0].publishList.map((item: { version: number }) => item.version)).toEqual([2, 1]);
      });

      it('文档里出现重复的 app id 时拒绝', async () => {
        const item = entry('demo', 1, page('h-4', 'v1'));
        const { body } = await admin('post', 'document/replace')
          .send({ version: '1', apps: [item, item] })
          .expect(200);
        expect(body).toMatchObject({ success: false, code: 400, message: '重复的 app id: demo' });
      });
    });
  });

  describe('令牌校验', () => {
    it('健康探针不需要令牌，三个端点都能不带令牌访问', async () => {
      for (const path of ['/health', '/health/live', '/health/ready']) {
        const { body } = await request(app.getHttpServer()).get(path).expect(200);
        expect(body).toMatchObject({ success: true, code: 200, data: { status: 'ok' } });
      }
    });
  });

  describe('通用接口 /common/*', () => {
    /** e2e-env.ts 里配的假桶的公开地址 */
    const OSS = 'https://test-bucket.oss-cn-beijing.aliyuncs.com';

    /** 申请上传凭证，默认带上传令牌 */
    const upload = (body: Record<string, unknown>, token: string = UPLOAD_TOKEN) =>
      request(app.getHttpServer()).post('/common/upload').auth(token, { type: 'bearer' }).send(body);

    it('不带令牌或令牌不对时返回 401，并且先于请求体校验', async () => {
      await request(app.getHttpServer()).post('/common/upload').send({}).expect(200, DENIED);
      await upload({}, 'wrong-token').expect(200, DENIED);
    });

    it('上传令牌和管理令牌都能申请', async () => {
      await upload({ contentType: 'image/png' }).expect(200);
      await upload({ contentType: 'image/png' }, TOKEN).expect(200);
    });

    it('申请成功：返回对象路径、上传地址、读取地址和失效时间', async () => {
      const before = Math.floor(Date.now() / 1000);
      const { body } = await upload({ contentType: 'image/png' }).expect(200);
      expect(body).toMatchObject({ success: true, code: 200 });
      const { key, putUrl, readUrl, expiresAt } = body.data;
      expect(Object.keys(body.data).sort()).toEqual(['expiresAt', 'key', 'putUrl', 'readUrl']);
      expect(key).toMatch(/^u\/common\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/);
      expect(putUrl.startsWith(`${OSS}/${key}?`)).toBe(true);
      expect(putUrl).toContain('OSSAccessKeyId=test-ak');
      expect(putUrl).toContain('Signature=');
      // 默认有效期 600 秒；SDK 把当前时间四舍五入到秒，允许上下 1 秒
      const expires = Math.floor(Date.parse(expiresAt) / 1000);
      expect(expires).toBeGreaterThanOrEqual(before + 600);
      expect(expires).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 601);
      expect(readUrl).toBe(`${OSS}/${key}`);
    });

    it('分组取自请求，扩展名由类型决定', async () => {
      const { body } = await upload({ scope: 'app-checkin', contentType: 'application/pdf' }).expect(200);
      expect(body.data.key).toMatch(/^u\/app-checkin\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.pdf$/);
    });

    it('缺少类型、非法分组、白名单外的类型都返回 400', async () => {
      const rejected = async (body: Record<string, unknown>, hint: string) => {
        const { body: error } = await upload(body).expect(200);
        expect(error).toMatchObject({ success: false, code: 400 });
        expect(error.message).toContain(hint);
      };
      await rejected({}, 'contentType');
      await rejected({ contentType: 'image/png', scope: '../app' }, 'scope');
      await rejected({ contentType: 'image/svg+xml' }, '不支持的文件类型');
    });

    it('请求体里的 key 字段被忽略，对象路径仍由网关生成', async () => {
      const { body } = await upload({ contentType: 'image/png', key: 'app-x/1/index.html' }).expect(200);
      expect(body.data.key).toMatch(/^u\/common\//);
    });
  });

  describe('页面入口', () => {
    it('按域名找到 app，返回注入了配置的 index.html 和自定义响应头', async () => {
      const ossIndexUrl = page('p-1', '<html><head></head><body>demo</body></html>');
      await deploy({ id: 'demo', version: 3, ossIndexUrl, domain: 'demo.test', config: { API_URL: 'https://api.test' } });
      await admin('post', 'app/update').send({ id: 'demo', headers: { 'x-app': 'demo' } }).expect(OK.post);

      const response = await visit('/', 'demo.test').expect(200).expect('Content-Type', 'text/html; charset=utf-8');
      expect(response.headers['x-app']).toBe('demo');
      // app.config 没配 SERVER_API 时，注入兜底值（env SERVER_API，默认 api.lightfish.top）
      expect(response.text).toContain(
        '<script>window.__ROUTER_APP_CONFIG__={"SERVER_API":"https://api.lightfish.top","API_URL":"https://api.test","version":3,"appName":"demo"};</script></head><body>demo</body></html>',
      );
    });

    it('按路径前缀匹配，子路径和查询串都算命中', async () => {
      await deploy({ id: 'admin', version: 1, ossIndexUrl: page('p-2', '<head></head>admin'), path: '/admin' });
      // 配置脚本会插在 </head> 前面，这里只看正文部分
      await visit('/admin', 'anything.test').expect(200, /<\/script><\/head>admin$/);
      await visit('/admin/users?page=2', 'anything.test').expect(200, /<\/script><\/head>admin$/);
    });

    it('没有匹配的 app 时返回 404 页面', async () => {
      const response = await visit('/x', 'nothing.test').expect(404);
      expect(response.text).toContain(errorPage(404, 'Not Found'));
    });

    it('停用的 app 不再对外服务', async () => {
      await deploy({ id: 'demo', version: 1, ossIndexUrl: page('p-3', 'v1'), domain: 'demo.test' });
      await visit('/', 'demo.test').expect(200);
      await admin('post', 'app/update').send({ id: 'demo', enable: false }).expect(OK.post);
      await visit('/', 'demo.test').expect(404);
    });

    it('回滚后页面换回旧版本的 index.html', async () => {
      await deploy({ id: 'demo', version: 1, ossIndexUrl: page('p-4', '<head></head>v1'), domain: 'demo.test' });
      await deploy({ id: 'demo', version: 2, ossIndexUrl: page('p-5', '<head></head>v2') });
      await admin('post', 'app/rollback').send({ id: 'demo', version: 1 }).expect(OK.post);

      const response = await visit('/', 'demo.test').expect(200);
      expect(response.text).toContain('</script></head>v1');
      expect(response.text).toContain('"version":1,"appName":"demo"');
    });

    it('HEAD 请求返回响应头，不带正文', async () => {
      await deploy({ id: 'demo', version: 1, ossIndexUrl: page('p-6', '<head></head>v1'), domain: 'demo.test' });
      await admin('post', 'app/update').send({ id: 'demo', headers: { 'x-app': 'demo' } }).expect(OK.post);
      const response = await request(app.getHttpServer()).head('/').set('Host', 'demo.test').expect(200);
      expect(response.headers['x-app']).toBe('demo');
      expect(response.text ?? '').toBe('');
    });

    it('上游返回错误时给 502 页面', async () => {
      await deploy({
        id: 'demo',
        version: 1,
        ossIndexUrl: page('p-7', 'boom', 500),
        domain: 'demo.test',
      });
      const response = await visit('/', 'demo.test').expect(502);
      expect(response.text).toContain(errorPage(502, 'Bad Gateway'));
    });

    it('网关自己的接口不会被页面入口接管', async () => {
      await deploy({ id: 'root', version: 1, ossIndexUrl: page('p-8', '<head></head>root'), path: '/' });
      const { body } = await request(app.getHttpServer()).get('/health').expect(200);
      expect(body).toMatchObject({ success: true, code: 200, data: { status: 'ok', ready: { status: 'ok' } } });
    });

    it('/common 路径也不会被页面入口接管', async () => {
      await deploy({ id: 'root', version: 1, ossIndexUrl: page('p-9', '<head></head>root'), path: '/' });
      const response = await visit('/common/upload', 'anything.test').expect(200);
      expect(response.headers['content-type']).toContain('application/json');
      expect(response.body).toMatchObject({ success: false, code: 404 });
    });
  });
});

describe('前端网关：对象存储密钥未配置 (e2e)', () => {
  let bareApp: INestApplication;

  beforeAll(async () => {
    // 这里按「只配了公开基址、密钥四项都没有」的环境再建一个服务：
    // 必须照常启动，只是上传关闭
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(UploadService)
      .useValue(
        await createUploadService({
          UPLOAD_URL_TTL_SECONDS: 600,
          UPLOAD_OSS_BASE_URL: 'https://test-bucket.oss-cn-beijing.aliyuncs.com',
        }),
      )
      .compile();
    bareApp = moduleRef.createNestApplication();
    bareApp.useLogger(['error']);
    await bareApp.init();
  });

  afterAll(async () => {
    await bareApp.close();
  });

  it('带令牌申请返回 503 并说明未配置，不带令牌仍是 401', async () => {
    const server = bareApp.getHttpServer();
    const { body } = await request(server)
      .post('/common/upload')
      .auth(UPLOAD_TOKEN, { type: 'bearer' })
      .send({ contentType: 'image/png' })
      .expect(200);
    expect(body).toMatchObject({ success: false, code: 503 });
    expect(body.message).toContain('上传服务未配置');
    await request(server).post('/common/upload').send({ contentType: 'image/png' }).expect(200, DENIED);
  });

  it('页面和管理接口不受影响', async () => {
    const server = bareApp.getHttpServer();
    await request(server).get('/health').expect(200);
    await request(server).post('/routers/app/get').auth(TOKEN, { type: 'bearer' }).send({ id: 'nope' }).expect(200, {
      success: false,
      code: 404,
      message: '未找到 app: nope',
    });
  });
});
