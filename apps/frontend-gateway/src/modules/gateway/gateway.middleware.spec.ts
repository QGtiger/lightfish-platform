import { isReservedPath } from './gateway.middleware';

describe('isReservedPath', () => {
  it('网关自己的接口路径不交给页面入口', () => {
    for (const path of [
      '/health',
      '/health/live',
      '/routers',
      '/routers/app/deploy',
      '/common',
      '/common/upload',
    ]) {
      expect(isReservedPath(path)).toBe(true);
    }
  });

  it('其余路径仍然交给页面入口', () => {
    for (const path of ['/', '/demo', '/healthz', '/routersx', '/commons', '/commonx']) {
      expect(isReservedPath(path)).toBe(false);
    }
  });
});
