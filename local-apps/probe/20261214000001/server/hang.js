// 异步挂起：await 永不返回，验证外层超时兜底
module.exports.default = async function handler() {
  await new Promise(() => {});
};
