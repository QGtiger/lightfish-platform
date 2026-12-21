import { SetMetadata } from '@nestjs/common';

/** 免令牌的标记：标在控制器类或方法上，全局守卫直接放行（目前只有健康探针） */
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** 接受上传令牌的标记：标在控制器类或方法上时，UPLOAD_TOKEN 也能通过校验 */
export const ACCEPT_UPLOAD_TOKEN_KEY = 'acceptUploadToken';
export const AcceptUploadToken = () => SetMetadata(ACCEPT_UPLOAD_TOKEN_KEY, true);
