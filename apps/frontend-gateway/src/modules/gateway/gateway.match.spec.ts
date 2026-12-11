import { matchRouterApp } from './gateway.match';

interface TestApp {
  id: string;
  domain?: string;
  path?: string;
  enabled: boolean;
}

const app = (
  id: string,
  extra: Partial<Pick<TestApp, 'domain' | 'path' | 'enabled'>> = {},
): TestApp => ({ id, enabled: true, ...extra });

const apps: TestApp[] = [
  app('root', { path: '/' }),
  app('docs', { path: '/docs' }),
  app('blog', { domain: 'blog.example.com' }),
  app('both', { domain: 'a.example.com', path: '/app' }),
  app('off', { domain: 'off.example.com', enabled: false }),
  // 既没绑域名也没绑路径
  app('bare'),
];

describe('matchRouterApp', () => {
  it('按域名精确匹配', () => {
    expect(matchRouterApp(apps, 'blog.example.com', '/x')).toBe(apps[2]);
    expect(matchRouterApp(apps, 'blog.example.com', '/x/y')).toBe(apps[2]);
  });

  it('Host 带端口、大小写不一致也能匹配', () => {
    expect(matchRouterApp(apps, 'BLOG.example.com:3000', '/x')).toBe(apps[2]);
  });

  it('只绑根路径的 app 会盖过只绑域名的 app（路径优先于域名）', () => {
    expect(matchRouterApp(apps, 'blog.example.com', '/')).toBe(apps[0]);
  });

  it('域名不同就不匹配', () => {
    expect(matchRouterApp(apps, 'other.example.com', '/x')).toBeUndefined();
  });

  it('按路径前缀匹配，前缀后面必须是斜杠或结尾', () => {
    expect(matchRouterApp(apps, 'any.example.com', '/docs')).toBe(apps[1]);
    expect(matchRouterApp(apps, 'any.example.com', '/docs/a/b')).toBe(apps[1]);
    expect(matchRouterApp(apps, 'any.example.com', '/docsX')).toBeUndefined();
  });

  it('路径末尾的斜杠和查询串不影响匹配', () => {
    expect(matchRouterApp(apps, 'any.example.com', '/docs/')).toBe(apps[1]);
    expect(matchRouterApp(apps, 'any.example.com', '/docs/?a=1')).toBe(apps[1]);
  });

  it('域名和路径同时满足时才算命中', () => {
    expect(matchRouterApp(apps, 'a.example.com', '/app/x')).toBe(apps[3]);
    expect(matchRouterApp(apps, 'a.example.com', '/other')).toBeUndefined();
  });

  it('多条命中时，路径更具体的优先于只绑域名的', () => {
    expect(matchRouterApp(apps, 'blog.example.com', '/docs/x')).toBe(apps[1]);
  });

  it('路径一样长时，绑了域名的优先', () => {
    const list = [app('no-domain', { path: '/same' }), app('has-domain', { path: '/same', domain: 'd.example.com' })];
    expect(matchRouterApp(list, 'd.example.com', '/same')).toBe(list[1]);
    expect(matchRouterApp(list, 'other.example.com', '/same')).toBe(list[0]);
  });

  it('完全相同时排在前面的优先', () => {
    const list = [app('first', { domain: 'd.example.com' }), app('second', { domain: 'd.example.com' })];
    expect(matchRouterApp(list, 'd.example.com', '/')).toBe(list[0]);
  });

  it('停用的 app 不参与匹配', () => {
    expect(matchRouterApp(apps, 'off.example.com', '/off')).toBeUndefined();
  });

  it('域名和路径都没绑定的 app 不参与匹配', () => {
    expect(matchRouterApp(apps, 'bare.example.com', '/anything')).toBeUndefined();
  });

  it('只绑根路径的 app 只匹配根路径', () => {
    expect(matchRouterApp(apps, 'any.example.com', '/')).toBe(apps[0]);
    expect(matchRouterApp(apps, 'any.example.com', '/x')).toBeUndefined();
  });

  it('绑定的路径没写开头的斜杠也按 / 处理', () => {
    const list = [app('admin', { path: 'admin' })];
    expect(matchRouterApp(list, 'any.example.com', '/admin/x')).toBe(list[0]);
  });

  it('IPv6 的 Host 取方括号里的部分', () => {
    const list = [app('local', { domain: '::1' })];
    expect(matchRouterApp(list, '[::1]:3000', '/x')).toBe(list[0]);
  });
});
