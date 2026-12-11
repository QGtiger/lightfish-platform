import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { typeormOptions } from './database/typeorm.options';

/**
 * 给 TypeORM 命令行用的数据源。
 * 先构建，再执行：pnpm --filter frontend-gateway db:generate src/migrations/<名字>
 * .env 由脚本里的 node --env-file-if-exists 加载，这里只读环境变量
 */

export default new DataSource(typeormOptions(process.env.DATABASE_URL ?? ''));
