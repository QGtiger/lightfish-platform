import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

/** POST /common/upload：申请上传凭证。对象路径由网关生成，调用方不传文件名和路径 */
export class UploadTicketDto {
  /** 文件的 MIME 类型，必须和类型白名单里的一项完全一致，如 image/png */
  @IsString()
  @IsNotEmpty()
  contentType: string;

  /** 分组，只用于归档和排查，缺省为 common */
  @IsOptional()
  @IsString()
  scope?: string;
}
