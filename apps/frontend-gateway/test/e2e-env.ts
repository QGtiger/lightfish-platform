import { resolveTestDatabaseUrl } from './test-database';

// 每个测试进程启动前执行：把环境变量指到测试库和固定的测试令牌上。
// process.env 优先于 .env 文件，所以不会碰到开发用的库。
process.env.DATABASE_URL = resolveTestDatabaseUrl();
process.env.ADMIN_TOKEN = 'test-token';
process.env.LOG_LEVEL = 'error';
