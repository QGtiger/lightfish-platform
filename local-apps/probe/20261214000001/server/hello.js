// 通用探针：回显参数、租户信息、沙箱内可见的环境变量键、数据库是否注入
module.exports.default = function handler(c) {
  console.log('hello-from-handler');
  return {
    message: 'hello',
    params: c.get('params') || {},
    appName: c.get('appName'),
    version: c.get('version'),
    envKeys: Object.keys(process.env).sort(),
    hasDb: !!c.get('db'),
  };
};
