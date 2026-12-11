import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

export interface HealthPayload {
  status: 'ok' | 'error';
  uptime: number;
  timestamp: string;
}

/** 就绪探测的超时（毫秒） */
const PROBE_TIMEOUT_MS = 2_000;

@Injectable()
export class HealthService {
  private readonly startedAt = Date.now();

  constructor(private readonly dataSource: DataSource) {}

  /** 进程活着就返回 ok */
  getLiveness(): HealthPayload {
    return {
      status: 'ok',
      uptime: Math.floor((Date.now() - this.startedAt) / 1000),
      timestamp: new Date().toISOString(),
    };
  }

  /** 能连上数据库才算就绪 */
  async getReadiness(): Promise<HealthPayload> {
    let ok = false;
    try {
      ok = await Promise.race([
        this.dataSource.query('SELECT 1').then(
          () => true,
          () => false,
        ),
        new Promise<false>((resolve) => {
          setTimeout(() => resolve(false), PROBE_TIMEOUT_MS).unref();
        }),
      ]);
    } catch {
      ok = false;
    }
    return { ...this.getLiveness(), status: ok ? 'ok' : 'error' };
  }
}
