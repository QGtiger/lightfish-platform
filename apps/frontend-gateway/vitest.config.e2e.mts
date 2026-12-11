import { defineConfig } from 'vitest/config';

// 端到端测试：连真实的 PostgreSQL（单独的测试库），文件放在 test/ 目录
export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.e2e-spec.ts'],
    setupFiles: ['reflect-metadata', './test/e2e-env.ts'],
    globalSetup: './test/e2e-global-setup.ts',
    // 所有文件共用一个测试库，不能并行跑
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
