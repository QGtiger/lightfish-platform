/** 上传凭证：调用方拿着它把文件直接传到对象存储 */
export interface UploadTicket {
  /** 对象路径，如 u/common/2026/12/<uuid>.png */
  key: string;
  /** 上传地址：只能 PUT，限时有效；请求头 Content-Type 必须等于申请时的 contentType */
  putUrl: string;
  /** 读取地址：公开直链，不过期 */
  readUrl: string;
  /** putUrl 的失效时间（ISO 8601，UTC） */
  expiresAt: string;
}

/** 预签名地址的签发。签名是纯本地计算，不访问对象存储 */
export interface UrlSigner {
  signPut(key: string, contentType: string, expiresInSeconds: number): { url: string; expiresAt: Date };
}
