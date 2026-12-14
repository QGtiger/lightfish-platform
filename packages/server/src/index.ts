/**
 * 库入口：业务项目在 server.config.js / drizzle.config.ts 中可写
 * `import { defineConfig } from '@lightfish/server'`
 */
export { defineConfig } from './commands/shared/config';
export type { Config } from './commands/shared/types';
export type { RouteHandler, ContextWithDb } from '@lightfish/server-shared';
export {
  BUILTIN_DATABASE_SCHEMA_DIR,
  BUILTIN_DATABASE_MIGRATIONS_DIR,
} from './commands/shared/config';

