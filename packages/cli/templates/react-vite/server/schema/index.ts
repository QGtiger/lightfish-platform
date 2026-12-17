import { pgSchema } from 'drizzle-orm/pg-core';

// 使用应用名称作为schema前缀
const appSchema = pgSchema('__PROJECT_NAME__');

/**
 * 表定义示例（默认注释——不带库的项目不为它建表；需要时取消注释并按需修改，
 * 顶部的类型导入一并放开，改完执行 `pnpm db:push` 同步到数据库）。
 * 发布时迁移目标由发布客户端注入（线上库），本地开发连 .env / fallback 的开发库。
 */
// import { integer, varchar, boolean, timestamp } from 'drizzle-orm/pg-core';
// export const usersTable = appSchema.table("users", {
//   id: integer().primaryKey().generatedAlwaysAsIdentity(),
//   email: varchar({ length: 255 }).notNull().unique(),
//   displayName: varchar({ length: 255 }).notNull(),
//   phone: varchar({ length: 50 }),
//   remark: varchar({ length: 500 }),
//   active: boolean().notNull().default(true),
//   createdAt: timestamp().notNull().defaultNow(),
//   updatedAt: timestamp().notNull().defaultNow(),
// });
