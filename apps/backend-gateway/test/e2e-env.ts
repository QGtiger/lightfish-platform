import { resolveTestDatabaseUrl } from './test-database';

// 每个测试进程启动前执行：把环境变量指到测试库和 fixture 产物目录。
// process.env 优先于 .env 文件，所以不会碰到开发用的库。
process.env.DATABASE_URL = resolveTestDatabaseUrl();
// 本地开发 dev 脚本固定 PORT=3001，测试不需要监听端口，但配置校验要有值
process.env.PORT = '3101';
process.env.LOCAL_DEV_DIR = './test/fixtures/apps';
process.env.LOG_LEVEL = 'error';
