/** 文档结构的版本号。字段有增减时递增它。 */
export const DEFAULT_ROUTERS_DOC_VERSION = '1';

/** 一条发布记录 */
export interface RouterPublishRecord {
  version: number;
  ossIndexUrl: string;
  publishedAt: string;
  note?: string;
}

/** 一个 app 的完整信息。字段名沿用旧的 routers.json，调用方不用改 */
export interface RouterApp {
  id: string;
  domain?: string;
  path?: string;
  enable: boolean;
  /** 业务自定义的公开配置，会原样注入到页面 */
  config?: Record<string, unknown>;
  /** 页面入口返回时的自定义响应头 */
  headers?: Record<string, string>;
  currentVersion: number;
  /** 当前指针指向的那个版本的 index.html 地址 */
  ossIndexUrl: string;
  publishList: RouterPublishRecord[];
}

/** 整份应用接入配置 */
export interface RoutersDocument {
  version: string;
  apps: RouterApp[];
}

/** 参与页面匹配的最小字段 */
export interface RouteApp {
  domain?: string;
  path?: string;
  enabled: boolean;
}

/** 页面入口用的路由表快照里的一条 */
export interface RouteAppSnapshot extends RouteApp {
  id: string;
  currentVersion: number;
  ossIndexUrl: string;
  config: Record<string, unknown>;
  headers: Record<string, string>;
}
