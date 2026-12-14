// 返回原生 Response：验证透传（不包 success/data/code 包装）
module.exports.default = function handler() {
  return new Response('raw-body', { status: 202, headers: { 'x-probe': '1' } });
};
