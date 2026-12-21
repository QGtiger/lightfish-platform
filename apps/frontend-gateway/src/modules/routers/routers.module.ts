import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppEntity, AppVersionEntity } from '@lightfish/platform-registry';
import { RoutersController } from './routers.controller';
import { RoutersService } from './routers.service';

/** 应用接入配置：实体、DTO、发布控制面都在这个模块里 */
@Module({
  imports: [TypeOrmModule.forFeature([AppEntity, AppVersionEntity])],
  controllers: [RoutersController],
  providers: [RoutersService],
  exports: [RoutersService],
})
export class RoutersModule {}
