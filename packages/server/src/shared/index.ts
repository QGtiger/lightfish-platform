/**
 * /shared 子导出的转发层。
 *
 * 运行时契约已拆分到 @lightfish/server-shared，这里保持包的对外子路径不变，
 * app 代码里 `import '@lightfish/server/shared'` 继续工作，零改造。
 */
export * from '@lightfish/server-shared';
