import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { bigintToNumber } from './bigint-to-number';
import { AppEntity } from './app.entity';

/**
 * 一条发布记录。发布追加一条，回滚只移动 apps.currentVersion。
 * version 用 bigint：版本号是 14 位的时间戳，integer 存不下。
 */
@Entity('app_versions')
@Index('app_versions_app_id_version_uq', ['app', 'version'], { unique: true })
export class AppVersionEntity {
  /** 自增，决定发布历史的顺序 */
  @PrimaryGeneratedColumn()
  id: number;

  // 关联生成的外键列默认可为空，这里显式要求必须有所属的 app
  @ManyToOne(() => AppEntity, (app) => app.versions, { onDelete: 'CASCADE', nullable: false })
  app: AppEntity;

  @Column('bigint', { transformer: bigintToNumber })
  version: number;

  /** 这个版本的 index.html 地址 */
  @Column('text')
  ossIndexUrl: string;

  @Column('text', { nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
