// 方法约束：只允许 GET
module.exports.method = 'GET';
module.exports.default = function handler() {
  return { ok: true };
};
