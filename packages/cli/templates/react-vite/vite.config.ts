import { defineConfig, type Plugin } from "vite";
import { CodeInspectorPlugin } from "code-inspector-plugin";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { apiServerPlugin } from "@lightfish/server/plugin";
import path from "node:path";

function normalizeBase(raw: string | undefined): string {
  if (!raw || raw === "/") return "/";
  return raw.endsWith("/") ? raw : `${raw}/`;
}

/**
 * 构建产物资源前缀（发布时由发布客户端自动注入，本地开发无需配置）：
 * - GOLIVE_ASSET_BASE：golive / lightfish publish 注入的完整 OSS 地址（版本号已填充）
 * - VITE_BASE_URL：兼容旧通道
 * - 都没有 → 根路径（本地 dev）
 */
function resolveAssetBase(): string {
  return normalizeBase(process.env.GOLIVE_ASSET_BASE ?? process.env.VITE_BASE_URL);
}

function defineAppConfig() {
  return {};
}

/** 仅本地 dev（vite serve）时在 HTML 最前注入，先于应用脚本执行 */
function injectRouterAppConfigDev(): Plugin {
  return {
    name: "inject-router-app-config-dev",
    transformIndexHtml(html, ctx) {
      if (!ctx.server) {
        return html;
      }
      return html.replace(
        /<head(\s[^>]*)?>/i,
        `<head$1><script>window.__ROUTER_APP_CONFIG__=${JSON.stringify(
          defineAppConfig(),
        )}</script>`,
      );
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  base: resolveAssetBase(),
  plugins: [
    // code-inspector 需在 react 插件之前注册（官方要求，顺序颠倒会有启动警告）
    CodeInspectorPlugin({
      bundler: "vite",
      editor: "code",
    }),
    injectRouterAppConfigDev(),
    react(),
    tailwindcss(),
    apiServerPlugin(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    host: "0.0.0.0",
    allowedHosts: true,
    // 开发服务响应头配置
    headers: {
      "Content-Security-Policy": "frame-ancestors *;",
    },
  },
});
