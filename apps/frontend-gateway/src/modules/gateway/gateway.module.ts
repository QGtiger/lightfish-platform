import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { RoutersModule } from '../routers/routers.module';
import { GatewayMiddleware } from './gateway.middleware';
import { GatewayService } from './gateway.service';

/** 页面入口（HTML Entry + 配置注入） */
@Module({
  imports: [RoutersModule],
  providers: [GatewayMiddleware, GatewayService],
})
export class GatewayModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(GatewayMiddleware).forRoutes('*');
  }
}
