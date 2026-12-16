import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPinoLogger } from './logger';
import { logFileDate } from './retention';

function makeTempDir(): string {
  return mkdtempSync(join(tmpdir(), 'trace-logger-'));
}

describe('pino logger 落盘', () => {
  it('配置 traceDir 时 event 落盘为按天命名的 JSON Lines（字段摊平）', async () => {
    const dir = makeTempDir();
    const logger = await createPinoLogger({ logLevel: 'error', traceDir: dir });
    logger.event({ traceId: 'req-x', code: 200, msg: 'backend-gateway started' });
    await logger.close();

    const files = readdirSync(dir).filter((f) => logFileDate(f) !== undefined);
    expect(files).toHaveLength(1);
    const lines = readFileSync(join(dir, files[0]), 'utf-8').trim().split('\n');
    expect(lines).toHaveLength(1);
    const record = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(record).toMatchObject({ traceId: 'req-x', code: 200, level: 'info', msg: 'backend-gateway started' });
    expect(typeof record.time).toBe('string');
  });

  it('LOG_LEVEL=error 时普通消息被门控，event 恒写', async () => {
    const dir = makeTempDir();
    const logger = await createPinoLogger({ logLevel: 'error', traceDir: dir });
    logger.error('kept-error');
    logger.debug('gated-debug');
    logger.info('gated-info');
    logger.event({ traceId: 'req-x' });
    await logger.close();

    const content = readdirSync(dir)
      .filter((f) => logFileDate(f) !== undefined)
      .map((f) => readFileSync(join(dir, f), 'utf-8'))
      .join('');
    expect(content).toContain('kept-error');
    expect(content).toContain('req-x');
    expect(content).not.toContain('gated-debug');
    expect(content).not.toContain('gated-info');
  });

  it('未配置 traceDir 时不落盘，close 安全返回', async () => {
    const dir = makeTempDir();
    const logger = await createPinoLogger({ logLevel: 'error' });
    logger.event({ a: 1 });
    logger.info('stdout only');
    await logger.close();
    expect(readdirSync(dir)).toHaveLength(0);
    expect(existsSync(dir)).toBe(true);
  });
});
