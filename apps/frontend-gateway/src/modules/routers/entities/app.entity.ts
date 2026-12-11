import { Column, CreateDateColumn, Entity, OneToMany, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { bigintToNumber } from './bigint-to-number';
import { AppVersionEntity } from './app-version.entity';

/**
 * 应用接入配置里的一个 app。
 * id 同时是 app 名；domain + path 决定页面入口怎么匹配到它。
 */
@Entity('apps')
export class AppEntity {
  @PrimaryColumn('text')
  id: string;

  /** 绑定的域名，可空 */
  @Column('text', { nullable: true })
  domain: string | null;

  /** 绑定的路径前缀，可空 */
  @Column('text', { nullable: true })
  path: string | null;

  /** 停用后不再匹配页面请求 */
  @Column('boolean', { default: true })
  enabled: boolean;

  // jsonb 列的默认值直接写对象。写成 () => "'{}'::jsonb" 的话，TypeORM 读库时拿到的是 '{}'，
  // 和实体对不上，每次生成迁移都会多出一条重设默认值的语句
  /** 注入给前端 window.__ROUTER_APP_CONFIG__ 的公开配置 */
  @Column('jsonb', { default: {} })
  config: Record<string, unknown>;

  /** 页面入口返回时的自定义响应头 */
  @Column('jsonb', { default: {} })
  headers: Record<string, string>;

  /** 当前指针：指向这个 app 的一条发布记录 */
  @Column('bigint', { transformer: bigintToNumber })
  currentVersion: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => AppVersionEntity, (version) => version.app)
  versions: AppVersionEntity[];
}
