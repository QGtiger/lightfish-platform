import { readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 落盘文件保留清理（sweeper）。
 * pino-roll 负责「按天切」，这里负责「按天删」：文件名即日期，超过保留天数即删除。
 * 目录不存在、文件被占用都静默跳过——清理失败只影响磁盘占用，不影响服务。
 */

/** 与 logger.ts 里 pino-roll 的命名对齐：backend.<yyyy-MM-dd>[.<序号>].log（pino-roll 4 会追加序号段） */
const FILE_PATTERN = /^backend\.(\d{4}-\d{2}-\d{2})(?:\.\d+)?\.log$/;

export function logFileDate(fileName: string): string | undefined {
  return FILE_PATTERN.exec(fileName)?.[1];
}

/** 删除超过保留天数的日志文件，返回被删除的文件名 */
export function sweepExpiredLogs(dir: string, retentionDays: number, now: Date = new Date()): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const removed: string[] = [];
  for (const name of entries) {
    const dateStr = logFileDate(name);
    if (!dateStr) {
      continue;
    }
    const fileDay = new Date(`${dateStr}T00:00:00`).getTime();
    const ageDays = Math.floor((now.getTime() - fileDay) / 86_400_000);
    if (ageDays >= retentionDays) {
      try {
        unlinkSync(join(dir, name));
        removed.push(name);
      } catch {
        // 文件正被写或权限问题：留给下一次清扫
      }
    }
  }
  return removed;
}
