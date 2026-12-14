// 业务错误：抛带业务码的 ServerError（运行时由沙箱 require 白名单内的 shared 提供）
module.exports.default = async function handler() {
  const { ServerError } = require('@lightfish/server/shared');
  throw new ServerError('用户不存在', 404);
};
