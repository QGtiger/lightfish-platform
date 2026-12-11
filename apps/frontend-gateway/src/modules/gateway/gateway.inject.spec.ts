import { runInNewContext } from 'node:vm';
import { injectRouterAppConfig } from './gateway.inject';

const SCRIPT = /<script>window\.__ROUTER_APP_CONFIG__=(.*?);<\/script>/s;

/** 把注入的脚本跑一遍，取出它赋给 window.__ROUTER_APP_CONFIG__ 的对象 */
function runInjected(html: string): Record<string, unknown> {
  const match = SCRIPT.exec(html);
  if (!match) {
    throw new Error('没有找到注入的脚本');
  }
  const window: { __ROUTER_APP_CONFIG__?: Record<string, unknown> } = {};
  runInNewContext(`window.__ROUTER_APP_CONFIG__=${match[1]};`, { window });
  return window.__ROUTER_APP_CONFIG__ ?? {};
}

describe('injectRouterAppConfig', () => {
  it('注入到 </head> 之前', () => {
    const html = injectRouterAppConfig(
      '<html><head><title>t</title></head><body></body></html>',
      { a: 1 },
    );
    expect(html).toBe(
      '<html><head><title>t</title><script>window.__ROUTER_APP_CONFIG__={"a":1};</script></head><body></body></html>',
    );
  });

  it('</head> 是大写时也能识别', () => {
    const html = injectRouterAppConfig('<HTML><HEAD></HEAD></HTML>', {});
    expect(html).toContain('<script>window.__ROUTER_APP_CONFIG__={};</script></HEAD>');
  });

  it('没有 </head> 时放在最前面', () => {
    const html = injectRouterAppConfig('<p>hi</p>', {});
    expect(html.startsWith('<script>window.__ROUTER_APP_CONFIG__={};</script><p>hi</p>')).toBe(true);
  });

  it('注入的内容是合法脚本，能还原出配置', () => {
    const config = { appName: 'demo', version: 20261211000001, nested: { ok: true } };
    expect(runInjected(injectRouterAppConfig('<head></head>', config))).toEqual(config);
  });

  it('配置里带 </script> 时会被转义，不会提前结束脚本', () => {
    const config = { evil: '</script><script>alert(1)</script>' };
    const html = injectRouterAppConfig('<head></head>', config);
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(runInjected(html)).toEqual(config);
  });

  it('配置里的行分隔符也会被转义', () => {
    const html = injectRouterAppConfig('<head></head>', { text: '\u2028\u2029' });
    expect(html).not.toContain('\u2028');
    expect(html).not.toContain('\u2029');
  });
});
