import { defineConfig } from 'vitest/config';

// 端到端测试：连真实的 PostgreSQL（单独的测试库）+ 本地产物 fixture
export default defineConfig({
  test: {
    globals: true,
    // e2e-env.ts 在每个测试文件加载前把 DATABASE_URL 指到测试库（此前缺失这行，
    // 测试进程拿到的是 .env 的开发库连接，隔离形同虚设）
    setupFiles: ['reflect-metadata', './test/e2e-env.ts'],
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: './test/e2e-global-setup.ts',
    // 所有文件共用一个测试库，不能并行跑
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
