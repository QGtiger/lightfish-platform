import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { logFileDate, sweepExpiredLogs } from './retention';

function makeTempDir(): string {
  return mkdtempSync(join(tmpdir(), 'trace-retention-'));
}

function touch(dir: string, name: string): void {
  writeFileSync(join(dir, name), 'line\n');
}

describe('日志保留清理', () => {
  it('从文件名解析日期', () => {
    expect(logFileDate('backend.2026-12-15.log')).toBe('2026-12-15');
    expect(logFileDate('backend.log')).toBeUndefined();
    expect(logFileDate('other.2026-12-15.log')).toBeUndefined();
  });

  it('只删超过保留天数的日志文件，保留期内与无关文件不动', () => {
    const dir = makeTempDir();
    touch(dir, 'backend.2020-01-01.log');
    touch(dir, 'backend.2026-12-15.log');
    // 距 2026-12-15 为 25 天 < 30 保留
    touch(dir, 'backend.2026-11-20.log');
    touch(dir, 'README.md');

    const removed = sweepExpiredLogs(dir, 30, new Date('2026-12-15T12:00:00'));

    expect(removed).toEqual(['backend.2020-01-01.log']);
    expect(existsSync(join(dir, 'backend.2020-01-01.log'))).toBe(false);
    expect(existsSync(join(dir, 'backend.2026-12-15.log'))).toBe(true);
    expect(existsSync(join(dir, 'backend.2026-11-20.log'))).toBe(true);
    expect(existsSync(join(dir, 'README.md'))).toBe(true);
  });

  it('保留天数为 1 时昨天的文件即过期', () => {
    const dir = makeTempDir();
    touch(dir, 'backend.2026-12-14.log');
    const removed = sweepExpiredLogs(dir, 1, new Date('2026-12-15T08:00:00'));
    expect(removed).toEqual(['backend.2026-12-14.log']);
  });

  it('目录不存在时安全返回空', () => {
    expect(sweepExpiredLogs(join(makeTempDir(), 'not-exist'), 30)).toEqual([]);
  });
});
