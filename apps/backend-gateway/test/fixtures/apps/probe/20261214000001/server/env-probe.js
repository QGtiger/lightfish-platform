// 环境变量探针
module.exports.default = function handler() {
  return { envKeys: Object.keys(process.env).sort(), dbUrlVisible: !!process.env.DATABASE_URL };
};
