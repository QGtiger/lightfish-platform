import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../../common/auth.decorators';
import type { HealthPayload } from './health.service';
import { HealthService } from './health.service';

// 健康探针免令牌：容器的健康检查和排障的 curl 都不会带令牌
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  /** 存活和就绪的汇总，有不正常的项目时返回 503 */
  @Get()
  async getHealth(@Res({ passthrough: true }) res: Response) {
    const live = this.healthService.getLiveness();
    const ready = await this.healthService.getReadiness();
    res.status(ready.status === 'ok' ? 200 : 503);
    return {
      status: ready.status === 'ok' ? 'ok' : 'error',
      uptime: live.uptime,
      timestamp: live.timestamp,
      live,
      ready,
    };
  }

  /** 存活探针：进程活着就行 */
  @Get('live')
  getLive(): HealthPayload {
    return this.healthService.getLiveness();
  }

  /** 就绪探针：能连上数据库才算就绪 */
  @Get('ready')
  async getReady(@Res({ passthrough: true }) res: Response): Promise<HealthPayload> {
    const ready = await this.healthService.getReadiness();
    res.status(ready.status === 'ok' ? 200 : 503);
    return ready;
  }
}
