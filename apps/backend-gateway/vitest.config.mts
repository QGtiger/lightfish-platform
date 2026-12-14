import { defineConfig } from 'vitest/config';

// 单元测试：不连数据库，文件放在源码旁边（src/**/*.spec.ts）
export default defineConfig({
  test: {
    globals: true,
    include: ['src/**/*.spec.ts'],
    // workspace 软链包默认会被 vitest 内联为源码，导致每个测试文件拿到独立的
    // ServerError 类（instanceof 跨文件失效）。声明为 external，让所有测试文件
    // 与运行时一样解析到同一个 dist 模块。
    server: {
      deps: {
        external: [/@lightfish[/\\]server-shared/],
      },
    },
  },
});
