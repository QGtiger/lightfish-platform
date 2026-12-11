import type { ValueTransformer } from 'typeorm';

/**
 * PostgreSQL 的 bigint 读出来是字符串，这里统一转成数字。
 * 单独放一个文件：实体之间会互相引用，放在实体文件里会因循环引用拿到 undefined。
 */
export const bigintToNumber: ValueTransformer = {
  from: (value: string | null) => (value === null ? null : Number(value)),
  to: (value: number | null) => value,
};
