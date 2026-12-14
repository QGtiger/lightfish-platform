import { defineConfig, type Options } from 'tsup';

const nodeConfig: Options = {
  entry: ['src/cli.ts', 'src/index.ts', 'src/plugin/vitePlugin.mts', 'src/shared/index.ts'],
  format: ['cjs'],
  target: 'node22',
  outDir: 'dist',
  sourcemap: false,
  clean: false,
  dts: true,
  minify: false,
  shims: false,
  skipNodeModulesBundle: true,
  treeshake: true,
  onSuccess: 'cp -r src/skills dist',
};


const apiConfig: Options = {
  entry: ['src/api/index.ts'],
  format: ['esm'],
  target: 'es2021',
  outDir: 'dist/api',
  sourcemap: false,
  clean: false,
  dts: true,
  minify: false,
  shims: false,
  skipNodeModulesBundle: true,
  treeshake: true,
};

export default defineConfig([
  nodeConfig,
  apiConfig,
]);
