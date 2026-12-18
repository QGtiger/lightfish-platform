import { config as loadProjectEnv } from 'dotenv'
import type { Plugin } from 'vite'
import { getRequestListener } from '@hono/node-server'
import { loadConfig } from '../commands/shared/config.js'

// 用户直接运行 vite（不经 CLI）时，这里负责在加载项目配置前把 .env 灌进
// process.env（只填充缺失键，不覆盖 shell/注入变量）。CLI 入口已各自加载，
// 双方重复加载为空操作。
loadProjectEnv()
import { createRouteResolver } from '../commands/shared/routeResolver.js'
import { buildHonoApp } from '@lightfish/server-shared'


export function apiServerPlugin(): Plugin {
  return {
    name: 'api-server',
    enforce: 'pre',
    async configureServer(server) {
      const config = await loadConfig()

      const resolver = createRouteResolver({
        apiDir: config.apiDir,
        resolveModule: (filePath) => {
          return server.ssrLoadModule(filePath) as Promise<any>
        },
      })

      const { app, close } = await buildHonoApp({
        databaseUrl: config.dbCredentials.url,
        dynamicRouteExecutor: resolver.dynamicRouteExecutor,
      })

      // 将 Hono 应用挂为 Vite dev server 的 connect 中间件：
      // 仅拦截 /api/* 同源处理，其余交回 Vite。单端口闭环，无需 proxy/端口/CORS 烦恼。
      const listener = getRequestListener(app.fetch)
      server.middlewares.use((req, res, next) => {
        if (req.url && req.url.startsWith('/api/')) {
          listener(req, res)
        } else {
          next()
        }
      })

      // Vite 关闭时释放路由监听器与数据库连接池
      server.httpServer?.on('close', () => {
        void resolver.close()
        void close()
      })
    }
  }
}
