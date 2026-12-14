import { build } from 'esbuild';
import { readdir, stat, mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { BUILD_EXTERNALS } from '@lightfish/server-shared';
import { loadConfig } from './shared/config';

interface ManifestEntry {
  pattern: string;
  file: string;
  params: string[];
}

const SKIP_DIRS = ['schema', 'shared'];

// external 清单来自运行时契约包（含子路径模式），与沙箱白名单同源引用
const EXTERNAL_PACKAGES: string[] = [
  ...BUILD_EXTERNALS,
  ...BUILD_EXTERNALS.map((pkg) => `${pkg}/*`),
];


/**
 * 递归收集路由处理器文件
 * @param routerRoot 路由根目录
 * @returns 路由文件路径数组
 */
async function collectHandlers(routerRoot: string): Promise<string[]> {
  const entries: string[] = [];

  async function walk(current: string): Promise<void> {
    const names = await readdir(current);
    for (const name of names) {
      if (SKIP_DIRS.includes(name)) continue;
      const full = join(current, name);
      const st = await stat(full);
      if (st.isDirectory()) {
        await walk(full);
      } else if (name === 'index.ts' || name === 'index.js') {
        entries.push(full);
      }
    }
  }

  await walk(routerRoot);
  return entries;
}



/**
 * 将路由文件路径转换为清单条目
 * @param entry 路由文件绝对路径
 * @param apiDir API 目录路径
 * @returns 清单条目对象
 */
function entryToManifest(entry: string, apiDir: string): ManifestEntry {
  const rel = relative(apiDir, entry).replace(/\\/g, '/');
  const pathPart = rel.replace(/\.ts$/, '');
  const segments = pathPart.split('/');
  
  const params: string[] = [];
  const patternSegments: string[] = [];
  
  for (const segment of segments) {
    const paramMatch = /^\[([^\]]+)]$/.exec(segment);
    if (paramMatch) {
      const paramName = paramMatch[1];
      params.push(paramName);
      patternSegments.push(':' + paramName);
    } else {
      patternSegments.push(segment);
    }
  }
  
  // 移除末尾的 'index'（非参数）
  if (patternSegments.length > 0 && patternSegments[patternSegments.length - 1] === 'index') {
    patternSegments.pop();
  }
  
  const pattern = '/' + patternSegments.join('/');
  
  return {
    pattern,
    file: `${pathPart}.js`,
    params,
  };
}

/**
 * 构建生产版本的路由处理器
 * 扫描路由文件，使用 esbuild 打包，并生成路由清单
 */
export async function buildCommand() {
  const startTime = Date.now();
  console.log('[build] Scanning handlers...');

  const config = await loadConfig();
  const apiDir = config.apiDir || './server/router';
  const outDir = './dist/server';

  let entries: string[] = [];
  try {
    const st = await stat(apiDir);
    if (!st.isDirectory()) {
      console.warn(`[build] ${apiDir} exists but is not a directory; writing empty manifest`);
    } else {
      entries = await collectHandlers(apiDir);
    }
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') {
      console.warn(`[build] Directory ${apiDir}/ does not exist; writing empty manifest`);
    } else {
      throw e;
    }
  }

  console.log(`[build] Found ${entries.length} handlers`);

  await mkdir(outDir, { recursive: true });

  if (entries.length > 0) {
    const result = await build({
      entryPoints: entries,
      bundle: true,
      outdir: outDir,
      format: 'cjs',
      platform: 'node',
      target: 'node20',
      external: EXTERNAL_PACKAGES,
      splitting: false,
      sourcemap: false,
      minify: false,
      outbase: apiDir,
      logLevel: 'info',
    });

    if (result.errors.length > 0) {
      console.error('[build] Build failed:', result.errors);
      process.exit(1);
    }
  }

  const manifest: ManifestEntry[] = entries.map(entry => entryToManifest(entry, apiDir));
  const manifestPath = join(outDir, 'manifest.json');
  await writeFile(manifestPath, JSON.stringify({routes: manifest}, null, 2));

  const elapsed = Date.now() - startTime;
  console.log(`[build] Done in ${elapsed}ms`);
  console.log(`[build] Output: ${outDir}/`);
  console.log(`[build] Manifest: ${manifestPath}`);
  console.log('[build] Routes:');
  for (const m of manifest) {
    console.log(`  ${m.pattern} -> ${m.file}`);
  }

  const chunkNames = (await readdir(outDir)).filter((n) => n.startsWith('chunk-') && n.endsWith('.js'));
  if (chunkNames.length > 0) {
    console.log('[build] Shared chunks (sync to OSS with handlers):');
    for (const n of chunkNames) {
      console.log(`  ${n}`);
    }
  }
}