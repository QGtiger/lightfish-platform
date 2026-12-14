/**
 * 应用接入配置的表结构。
 * 表的定义和迁移都在这里，两个网关共用同一份；
 * 迁移由 frontend-gateway 在启动时执行，这个包自己不连数据库。
 */
export { AppEntity } from './entities/app.entity';
export { AppVersionEntity } from './entities/app-version.entity';
export { MIGRATIONS } from './migrations';
export { typeormOptions } from './typeorm.options';
