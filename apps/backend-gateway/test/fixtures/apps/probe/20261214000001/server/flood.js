// 失控业务日志 fixture：先打一条超长消息（触发截断），再打远超上限的条数（触发封顶）
module.exports = {
  method: 'GET',
  default: async () => {
    console.log('x'.repeat(5000));
    for (let i = 0; i < 500; i += 1) {
      console.log(`flood-log-${i}`);
    }
    return { done: true };
  },
};
