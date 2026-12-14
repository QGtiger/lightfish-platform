// 流式响应：尽早 return 包着流的 Response，流在返回后继续 pump（不占 handler 超时）
module.exports.default = function handler() {
  const encoder = new TextEncoder();
  let n = 0;
  const stream = new ReadableStream({
    start(controller) {
      const timer = setInterval(() => {
        n += 1;
        controller.enqueue(encoder.encode('data: tick ' + n + '\n\n'));
        if (n === 3) {
          clearInterval(timer);
          controller.close();
        }
      }, 60);
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
};
