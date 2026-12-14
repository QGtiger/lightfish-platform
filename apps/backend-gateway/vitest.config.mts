import { defineConfig } from 'vitest/config';

// 单元测试：不连数据库，文件放在源码旁边（src/**/*.spec.ts）
export default defineConfig({
  test: {
    globals: true,
    include: ['src/**/*.spec.ts'],
  },
});
