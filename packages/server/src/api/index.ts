/**
 * 浏览器端通用 API 请求。
 *
 * 类型声明刻意不引用 axios 的类型（运行时仍由 axios 执行）：d.mts 里
 * `axios.AxiosInstance` 这类命名空间引用在消费方的 bundler 解析下会报
 * TS2503（Cannot find namespace 'axios'），且让未安装 axios 的项目
 * 无法通过类型检查。这里用局部结构类型表达同一能力。
 */

import axios from 'axios';

export interface RouterAppConfig {
  SERVER_API: string;
  version: string;
  appName: string;
}

const defaultRouterAppConfig: RouterAppConfig = {
  SERVER_API: '',
  version: 'latest',
  appName: 'local'
}

declare global {
  interface Window {
    __ROUTER_APP_CONFIG__?: RouterAppConfig;
  }
}

export function getRouterAppConfig(): RouterAppConfig {
  return {
    ...defaultRouterAppConfig,
    ...globalThis.window?.__ROUTER_APP_CONFIG__
  };
}

export function getBaseUrl(): string {
  const { SERVER_API, appName, version } = getRouterAppConfig()
  return `${SERVER_API}/api/${appName}/${version}`
}

/** 单次请求的 axios 配置子集（不含 url / baseURL，由 apiRequest 注入）。名称沿用历史 */
export type XybotApiRequestConfig = {
  method?: string;
  headers?: Record<string, string>;
  params?: Record<string, unknown>;
  timeout?: number;
  data?: unknown;
  signal?: AbortSignal;
  responseType?: 'json' | 'text';
};

/** axios 实例的最小结构类型（保持 d.mts 自包含，不依赖 axios 类型） */
export interface LightfishApiClient {
  defaults: { baseURL?: string };
  (config?: XybotApiRequestConfig & { url?: string }): Promise<{ data: unknown }>;
  request<T = unknown>(config?: XybotApiRequestConfig & { url?: string }): Promise<{ data: unknown }>;
}

export const lightfishApiClient = axios.create({
  baseURL: getBaseUrl(),
}) as unknown as LightfishApiClient;

/**
 * @param path 相对路径，如 `/hello` 或 `/hello`
 */
export async function apiRequest<T = unknown>(
  path: string,
  config?: XybotApiRequestConfig,
): Promise<{
  success: boolean,
  data: T,
  code: number,
  message?: string
}> {
  const url = path.startsWith('/') ? path : `/${path}`;

  const res = await lightfishApiClient({
    ...config,
    url,
  });
  return res.data as {
    success: boolean,
    data: T,
    code: number,
    message?: string
  };
}

export function getServerUrl(path: string) {
  const _path = path.startsWith('/') ? path : `/${path}`;
  return `${getBaseUrl()}${_path}`
}
