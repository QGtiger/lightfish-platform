/** pino-roll 未携带类型声明，这里给出用到的最小面 */
declare module 'pino-roll' {
  import type { DestinationStream } from 'pino';

  type RollStream = DestinationStream & {
    /** SonicBoom v4：无缓冲写入后关闭文件描述符（sync 模式下即完整关闭） */
    flushSync(): void;
    destroy(): void;
  };

  export default function createRollStream(options: {
    file: string;
    frequency?: 'daily' | 'hourly' | number;
    dateFormat?: string;
    extension?: string;
    mkdir?: boolean;
    sync?: boolean;
    limit?: { count?: number; removeOtherLogFiles?: boolean };
    [key: string]: unknown;
  }): Promise<RollStream>;
}
