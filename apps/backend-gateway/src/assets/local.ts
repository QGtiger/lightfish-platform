import { readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { ManifestNotFoundError, ModuleNotFoundError, type AssetFetcher, type Manifest } from './types';

/**
 * 本地目录实现（LOCAL_DEV_DIR）。目录结构：
 *   {dir}/{appName}/{version}/server/manifest.json
 *   {dir}/{appName}/{version}/server/{file}
 */
export function createLocalFetcher(dir: string): AssetFetcher {
  const base = resolve(dir);

  // file 来自 manifest，但仍然防一层路径穿越：解析后必须落在 base 里
  function resolveServerPath(appName: string, version: string, relative: string): string {
    const full = resolve(join(base, appName, version, 'server', relative));
    if (full !== base && !full.startsWith(base + sep)) {
      throw new ModuleNotFoundError(appName, version, relative);
    }
    return full;
  }

  return {
    name: 'local',

    async fetchManifest(appName: string, version: string): Promise<Manifest> {
      const path = resolve(join(base, appName, version, 'server', 'manifest.json'));
      if (!path.startsWith(base + sep)) {
        throw new ManifestNotFoundError(appName, version);
      }
      let content: string;
      try {
        content = await readFile(path, 'utf-8');
      } catch {
        throw new ManifestNotFoundError(appName, version);
      }
      return parseManifest(content, appName, version);
    },

    async fetchSource(appName: string, version: string, file: string): Promise<string> {
      try {
        return await readFile(resolveServerPath(appName, version, file), 'utf-8');
      } catch (error) {
        if (error instanceof ModuleNotFoundError) {
          throw error;
        }
        throw new ModuleNotFoundError(appName, version, file);
      }
    },
  };
}

/** manifest 结构校验：routes 必须是数组（空数组合法，表示该版本没有路由） */
export function parseManifest(content: string, appName: string, version: string): Manifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(`manifest for ${appName}@${version} is not valid JSON`);
  }
  const manifest = parsed as Manifest;
  if (!manifest || !Array.isArray(manifest.routes)) {
    throw new Error(`manifest for ${appName}@${version} is missing a routes array`);
  }
  return manifest;
}
