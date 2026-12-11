/**
 * 把运行时配置注入到 HTML 里，放在 </head> 之前，早于 app 自己的脚本执行。
 * 配置里的 <、U+2028、U+2029 会被转义，否则配置值里出现 </script> 会提前结束这段脚本。
 */
export function injectRouterAppConfig(
  html: string,
  appConfig: Record<string, unknown>,
): string {
  const json = JSON.stringify(appConfig)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const tag = `<script>window.__ROUTER_APP_CONFIG__=${json};</script>`;
  return /<\/head>/i.test(html)
    ? html.replace(/<\/head>/i, (head) => `${tag}${head}`)
    : tag + html;
}
