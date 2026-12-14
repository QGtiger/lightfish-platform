// 未预期错误：消息里带内部细节，验证脱敏（细节只进 trace，不进响应）
module.exports.default = function handler() {
  throw new Error('boom: pg connection postgres://user:secret@10.0.0.1/db');
};
