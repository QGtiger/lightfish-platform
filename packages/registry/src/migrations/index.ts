import type { MigrationInterface } from 'typeorm';
import { Init1796977214047 } from './1796977214047-Init';

/**
 * 全部数据库迁移，按先后顺序。新增迁移后在这里登记一行。
 * 迁移记录存在 typeorm_migrations 表里。
 */
export const MIGRATIONS: (new () => MigrationInterface)[] = [Init1796977214047];
