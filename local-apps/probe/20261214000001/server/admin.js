// 静态路由：验证静态优先于动态段
module.exports.default = function handler() {
  return { static: true };
};
