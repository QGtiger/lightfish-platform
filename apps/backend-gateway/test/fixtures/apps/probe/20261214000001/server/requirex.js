// 白名单外的模块：调用时 require，验证沙箱拦截
module.exports.default = function handler() {
  // eslint-disable-next-line no-undef
  const fs = require('fs');
  return { files: typeof fs.readdirSync };
};
