import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppEntity } from './entities/app.entity';
import { AppVersionEntity } from './entities/app-version.entity';
import { AdminGuard, adminTokenProvider } from './routers.guard';
import { RoutersController } from './routers.controller';
import { RoutersService } from './routers.service';

/** 应用接入配置：实体、DTO、发布控制面都在这个模块里 */
@Module({
  imports: [TypeOrmModule.forFeature([AppEntity, AppVersionEntity])],
  controllers: [RoutersController],
  providers: [RoutersService, AdminGuard, adminTokenProvider],
  exports: [RoutersService],
})
export class RoutersModule {}
