import { Module } from '@nestjs/common';
import { CommonController } from './common.controller';
import { uploadServiceProvider } from './upload.service';

/** 通用接口：平台级能力的入口，目前只有上传凭证 */
@Module({
  controllers: [CommonController],
  providers: [uploadServiceProvider],
})
export class CommonModule {}
