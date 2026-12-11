import { Logger, LogLevel } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import 'reflect-metadata';
import { AppModule } from './app.module';
import { toNestLogLevels, type Environment } from './config/environment';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get(ConfigService<Environment, true>);
  const logLevel = config.getOrThrow('LOG_LEVEL');

  app.useLogger(toNestLogLevels(logLevel) as LogLevel[]);
  app.enableCors();
  // 收到 SIGTERM 时关掉数据库连接、停掉定时器（docker stop 会发这个信号）
  app.enableShutdownHooks();
  await app.listen(config.getOrThrow('PORT'), '0.0.0.0');
  Logger.log(`前端网关已启动：http://localhost:${config.getOrThrow('PORT')}`, 'Bootstrap');
}

void bootstrap();
