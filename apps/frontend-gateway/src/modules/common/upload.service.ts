import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../config/environment';
import { createOssUrlSigner } from './oss-signer';
import type { UploadTicketDto } from './upload.dto';
import type { UploadTicket, UrlSigner } from './upload.types';

/** 上传对象在桶里的根前缀，和发布产物的 {appName}/{version}/ 分开 */
const UPLOAD_ROOT = 'u';

/** 分组的格式：小写字母、数字、-、_，以字母或数字开头，不超过 32 位 */
const SCOPE_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const DEFAULT_SCOPE = 'common';

/** 类型白名单：MIME 类型 -> 对象路径里的扩展名。不含 svg、html 这类能内嵌脚本的类型 */
const EXT_BY_CONTENT_TYPE: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'application/json': 'json',
  'audio/mpeg': 'mp3',
  // 浏览器对 .mp3 有时报的是 audio/mp3
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};
const ALLOWED_CONTENT_TYPES = Object.keys(EXT_BY_CONTENT_TYPE).join(', ');

/** 上传凭证接口读到的配置 */
export type UploadEnv = Pick<
  Environment,
  | 'UPLOAD_URL_TTL_SECONDS'
  | 'OSS_REGION'
  | 'OSS_BUCKET'
  | 'OSS_ACCESS_KEYID'
  | 'OSS_ACCESS_KEYSECRET'
  | 'UPLOAD_OSS_BASE_URL'
>;

/** 读取地址：桶的公开基址 + 对象路径，不带签名 */
export function toReadUrl(publicBaseUrl: string, key: string): string {
  return `${publicBaseUrl.replace(/\/+$/, '')}/${key}`;
}

/** 没配对象存储时占位：createTicket 在走到签名之前就已经拒绝了 */
const NO_SIGNER: UrlSigner = {
  signPut() {
    throw new Error('对象存储未配置，不应走到签名');
  },
};

@Injectable()
export class UploadService {
  /**
   * settings 为 null 表示对象存储没配置，接口返回 503。
   * publicBaseUrl 为 null 表示没配公开基址，读取地址用上传地址的主机名（桶的默认域名）
   */
  constructor(
    private readonly settings: { publicBaseUrl: string | null; ttlSeconds: number } | null,
    private readonly signer: UrlSigner,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** 申请上传凭证。对象路径全由这里生成，调用方指定不了文件落在哪 */
  createTicket(dto: UploadTicketDto): UploadTicket {
    if (!this.settings) {
      throw new ServiceUnavailableException(
        '上传服务未配置：请设置 OSS_REGION、OSS_BUCKET、OSS_ACCESS_KEYID、OSS_ACCESS_KEYSECRET',
      );
    }
    const ext = EXT_BY_CONTENT_TYPE[dto.contentType];
    if (!ext) {
      throw new BadRequestException(
        `不支持的文件类型: ${dto.contentType}，允许的类型: ${ALLOWED_CONTENT_TYPES}`,
      );
    }
    const scope = dto.scope?.trim() || DEFAULT_SCOPE;
    if (!SCOPE_PATTERN.test(scope)) {
      throw new BadRequestException('scope 只能包含小写字母、数字、-、_，以字母或数字开头，长度不超过 32');
    }

    // 按月分目录。用 UTC，不受容器时区影响
    const [year, month] = this.now().toISOString().slice(0, 7).split('-');
    const key = `${UPLOAD_ROOT}/${scope}/${year}/${month}/${randomUUID()}.${ext}`;
    const { url, expiresAt } = this.signer.signPut(key, dto.contentType, this.settings.ttlSeconds);
    // 没配公开基址时用桶的默认域名：上传地址的主机名就是它
    const publicBaseUrl = this.settings.publicBaseUrl ?? new URL(url).origin;
    return {
      key,
      putUrl: url,
      readUrl: toReadUrl(publicBaseUrl, key),
      expiresAt: expiresAt.toISOString(),
    };
  }
}

/**
 * 按环境变量创建服务：对象存储的密钥四项全都没有时功能关闭（全有或全无由启动校验保证）。
 * UPLOAD_OSS_BASE_URL 只是读取地址的覆盖项，没配时用桶的默认域名
 */
export async function createUploadService(env: UploadEnv): Promise<UploadService> {
  const {
    OSS_REGION: region,
    OSS_BUCKET: bucket,
    OSS_ACCESS_KEYID: accessKeyId,
    OSS_ACCESS_KEYSECRET: accessKeySecret,
    UPLOAD_OSS_BASE_URL: uploadBaseUrl,
  } = env;
  const configured = region && bucket && accessKeyId && accessKeySecret;
  if (!configured) {
    return new UploadService(null, NO_SIGNER);
  }
  const signer = await createOssUrlSigner({ region, bucket, accessKeyId, accessKeySecret });
  return new UploadService({ publicBaseUrl: uploadBaseUrl || null, ttlSeconds: env.UPLOAD_URL_TTL_SECONDS }, signer);
}

export const uploadServiceProvider = {
  provide: UploadService,
  inject: [ConfigService],
  useFactory: (config: ConfigService<Environment, true>) =>
    createUploadService({
      UPLOAD_URL_TTL_SECONDS: config.getOrThrow('UPLOAD_URL_TTL_SECONDS'),
      OSS_REGION: config.get('OSS_REGION'),
      OSS_BUCKET: config.get('OSS_BUCKET'),
      OSS_ACCESS_KEYID: config.get('OSS_ACCESS_KEYID'),
      OSS_ACCESS_KEYSECRET: config.get('OSS_ACCESS_KEYSECRET'),
      UPLOAD_OSS_BASE_URL: config.get('UPLOAD_OSS_BASE_URL'),
    }),
};
