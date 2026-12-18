/**
 * dotenv ^9 的 package.json exports 只有 main 入口、缺 types 条目，
 * nodenext 解析下自带声明不可达——这里给出用到的最小环境声明。
 */
declare module 'dotenv' {
  export interface DotenvConfigOptions {
    /** .env 文件路径，默认为 cwd/.env */
    path?: string;
    /** 已存在的 process.env 键是否被 .env 覆盖（默认 false，非覆盖式） */
    override?: boolean;
  }
  export interface DotenvConfigOutput {
    error?: Error;
  }
  /** 非覆盖式加载 .env：只填充 process.env 中尚不存在的键 */
  export function config(options?: DotenvConfigOptions): DotenvConfigOutput;
  export function parse(src: string): Record<string, string>;
}
