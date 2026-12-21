import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import 'reflect-metadata';
import { CommonFilter } from './common/common.filter';
import { CommonInterceptor } from './common/common.interceptor';
import { adminTokenProvider, TokenGuard, uploadTokenProvider } from './common/token.guard';
import { validateEnvironment, type Environment } from './config/environment';
import { typeormOptions } from '@lightfish/platform-registry';
import { CommonModule } from './modules/common/common.module';
import { GatewayModule } from './modules/gateway/gateway.module';
import { HealthModule } from './modules/health/health.module';
import { RoutersModule } from './modules/routers/routers.module';

@Module({
  imports: [
    // 启动时校验环境变量，缺什么直接报错并列出来。
    // pnpm dev 的工作目录是 apps/frontend-gateway，所以仓库根目录的 .env 在 ../../；
    // 容器里环境变量由 compose 注入，没有这些文件也不报错
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
      validate: validateEnvironment,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>) =>
        typeormOptions(config.getOrThrow('DATABASE_URL')),
    }),
    HealthModule,
    RoutersModule,
    CommonModule,
    GatewayModule,
  ],
  providers: [
    // 请求体自动转成 DTO 并按装饰器校验，没声明的字段丢掉
    { provide: APP_PIPE, useValue: new ValidationPipe({ whitelist: true, transform: true }) },
    { provide: APP_FILTER, useClass: CommonFilter },
    { provide: APP_INTERCEPTOR, useClass: CommonInterceptor },
    // 接口层默认都要带令牌：控制器不用各自挂守卫，免令牌的接口显式标 @Public()
    { provide: APP_GUARD, useClass: TokenGuard },
    adminTokenProvider,
    uploadTokenProvider,
  ],
})
export class AppModule {}
