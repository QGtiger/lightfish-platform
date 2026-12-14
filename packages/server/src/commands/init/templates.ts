/**
 * init 生成的文件内容（占位符 {{name}} 由 renderTemplate 替换）
 * 内联在源码中，避免运行时解析包路径、随包分发 templates 目录。
 */
export const INIT_XYBOT_SERVER_CONFIG = `import { defineConfig } from '@lightfish/server';

export default defineConfig({
  apiDir: '{{apiDir}}',
  appName: '{{appName}}', // 应用名称，用于数据库schema前缀
});
`;

export const INIT_HELLO_ROUTE = `import type { ContextWithDb } from '@lightfish/server'

export default async function hello(c: ContextWithDb) {
  // 获取数据库实例
  const db = c.get('db');

  if (!db) {
    return { message: 'Database not configured' };
  }

  // 示例查询（需要导入对应的 schema）
  // import { usersTable } from '../schema/users.js';
  // const allUsers = await db.select().from(usersTable);

  return {
    message: 'Hello from lightfish-server!',
    timestamp: new Date().toISOString(),
    database: db ? 'Connected' : 'Not connected',
  };
}
`;

export const INIT_SCHEMA_USERS = `import { pgSchema, integer, varchar, boolean, timestamp } from 'drizzle-orm/pg-core';

// 使用应用名称作为schema前缀
const appSchema = pgSchema('{{appName}}');

/**
 * 用户表
 */
export const usersTable = appSchema.table("users", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  email: varchar({ length: 255 }).notNull().unique(),
  displayName: varchar({ length: 255 }).notNull(),
  phone: varchar({ length: 50 }),
  remark: varchar({ length: 500 }),
  active: boolean().notNull().default(true),
  createdAt: timestamp().notNull().defaultNow(),
  updatedAt: timestamp().notNull().defaultNow(),
});
`;

