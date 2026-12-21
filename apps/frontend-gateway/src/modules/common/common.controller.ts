import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { AcceptUploadToken } from '../../common/auth.decorators';
import { UploadTicketDto } from './upload.dto';
import { UploadService } from './upload.service';

/**
 * 通用接口（/common/*）：给受信的工具和后台页面用的平台能力。
 * 令牌由人或工具持有，不进公开页面的打包产物。
 */
@AcceptUploadToken()
@Controller('common')
export class CommonController {
  constructor(private readonly uploadService: UploadService) {}

  /** 申请上传凭证：调用方拿到 putUrl 后把文件直接 PUT 到对象存储，文件内容不经过网关 */
  @Post('upload')
  @HttpCode(200)
  upload(@Body() body: UploadTicketDto) {
    return this.uploadService.createTicket(body);
  }
}
