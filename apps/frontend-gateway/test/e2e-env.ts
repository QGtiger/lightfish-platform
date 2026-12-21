import { resolveTestDatabaseUrl } from './test-database';

// 每个测试进程启动前执行：把环境变量指到测试库和固定的测试令牌上。
// process.env 优先于 .env 文件，所以不会碰到开发用的库。
process.env.DATABASE_URL = resolveTestDatabaseUrl();
process.env.ADMIN_TOKEN = 'test-token';
process.env.UPLOAD_TOKEN = 'upload-token';
process.env.LOG_LEVEL = 'error';

// 上传凭证接口用假的对象存储配置：签名是纯本地计算，测试不会访问对象存储。
// UPLOAD_OSS_BASE_URL 与测试桶的默认域名一致，读取地址断言不受影响
process.env.OSS_REGION = 'oss-cn-beijing';
process.env.OSS_BUCKET = 'test-bucket';
process.env.OSS_ACCESS_KEYID = 'test-ak';
process.env.OSS_ACCESS_KEYSECRET = 'test-sk';
process.env.UPLOAD_OSS_BASE_URL = 'https://test-bucket.oss-cn-beijing.aliyuncs.com';
