/**
 * 服务器配置接口
 */
export interface Config {
  /** API 路由文件目录，默认 './server/router' */
  apiDir: string;
  /** 应用名称，用于数据库schema前缀 */
  appName: string;
  /** 数据库连接串（显式声明优先于环境变量 DATABASE_URL；两者都未设置时命令报错） */
  databaseUrl?: string;
}

type DrizzleConfig = {
  out: string;
  schema: string;
  dialect: "postgresql";
  dbCredentials: {
    url: string;
  };
  schemaFilter: string[];
};

export type XybotServerConfig = Config & DrizzleConfig;
