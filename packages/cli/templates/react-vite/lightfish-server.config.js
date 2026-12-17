import { defineConfig } from '@lightfish/server';

// databaseUrl 解析优先级：这里的显式值 > 环境变量 DATABASE_URL > 报错
// - 发布（pnpm release / golive）：发布客户端注入线上库到 DATABASE_URL，本文件读取它 → 迁移进线上库
// - 本地开发（pnpm dev / db:push / build）：没有注入时落到这里的开发库串
// 不要把线上库写死在这里（会压过注入）；开发库串按需修改
export default defineConfig({
  apiDir: './server/router',
  appName: '__PROJECT_NAME__', // 应用名称，用于数据库schema前缀
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://用户:密码@localhost:5432/开发库名',
});
