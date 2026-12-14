import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs'],
  target: 'node22',
  outDir: 'dist',
  dts: true,
  sourcemap: false,
  clean: true,
  skipNodeModulesBundle: true,
  treeshake: true,
});
