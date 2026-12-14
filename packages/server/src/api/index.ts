/**
 * 浏览器端通用 API 请求。
 */

import axios, { type AxiosRequestConfig } from 'axios';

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

/** 单次请求的 axios 配置（不含 url / baseURL，由 apiRequest 注入） */
export type XybotApiRequestConfig = Omit<AxiosRequestConfig, 'url' | 'baseURL'>;

export const lightfishApiClient = axios.create({
  baseURL: getBaseUrl(),
})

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
  return res.data;
}

export function getServerUrl(path: string) {
  const _path = path.startsWith('/') ? path : `/${path}`;
  return `${getBaseUrl()}${_path}`
}
