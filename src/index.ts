import { realpathSync } from "node:fs";
import path from "node:path";
import { deleteAsync } from "del";
import type { Logger, Plugin } from "vite";
import type { CleanBuildOptions } from "./typing";

export type { CleanBuildOptions } from "./typing";

const pluginName = "vite-plugin-clean-build";

/**
 * Resolve symlinks so paths can be compared reliably before cleanup removes them.
 *
 * @param dir - Directory path to resolve.
 * @returns The canonical path, or a resolved path when it cannot be resolved.
 */
function canonicalDir(dir: string) {
  try {
    return realpathSync.native(dir);
  } catch {
    return path.resolve(dir);
  }
}

/**
 * Remove bundle entries whose resolved path falls under any deleted path.
 *
 * @param bundle - Output bundle keyed by file name.
 * @param bundleDir - Absolute directory the bundle file names are relative to.
 * @param deletedPaths - Absolute paths removed from disk.
 */
function pruneRemovedEntries(
  bundle: Record<string, unknown>,
  bundleDir: string,
  deletedPaths: string[],
) {
  const removed = new Set(deletedPaths);
  for (const fileName of Object.keys(bundle)) {
    let file = path.resolve(bundleDir, fileName);
    while (true) {
      if (removed.has(file)) {
        delete bundle[fileName];
        break;
      }
      const parent = path.dirname(file);
      if (parent === file) break;
      file = parent;
    }
  }
}

/**
 * Vite plugin that removes files matching `patterns` from the output directory
 * after a build.
 *
 * @param options - Plugin configuration.
 * @returns A Vite plugin.
 */
const cleanBuildPlugin = ({
  outputDir,
  patterns = [],
  verbose = false,
  silent = false,
}: CleanBuildOptions = {}): Plugin => {
  let resolvedOutputDir: string;
  let logger: Logger;

  /**
   * Delete matching paths under `cwd` and log results according to verbosity settings.
   *
   * @param cwd - Directory to clean.
   * @returns Deleted absolute paths, or an empty array on failure.
   */
  const cleanup = async (cwd: string) => {
    try {
      const deletedPaths = await deleteAsync(patterns, { cwd, dot: true });

      if (verbose && !silent) {
        if (deletedPaths.length === 0) {
          logger.info(`[${pluginName}] No matching paths found.`);
        } else {
          const pathLabel = deletedPaths.length === 1 ? "path" : "paths";
          const paths = deletedPaths.map(filePath => `  - ${filePath}`).join("\n");
          logger.info(`[${pluginName}] Removed ${deletedPaths.length} ${pathLabel}:\n${paths}`);
        }
      }
      return deletedPaths;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (!silent) logger.error(`[${pluginName}] Cleanup failed: ${errorMessage}`);
    }
    return [];
  };

  return {
    name: pluginName,
    enforce: "post",
    apply: "build",
    configResolved(config) {
      logger = config.logger;
      resolvedOutputDir = outputDir === undefined
        ? path.resolve(config.root, config.build.outDir)
        : path.resolve(outputDir);
    },
    async writeBundle(options, bundle) {
      if (!patterns.length) return;
      const dir = options.dir ?? (options.file && path.dirname(options.file));
      // Resolve symlinks before cleanup can remove the output directory.
      const bundleDir = dir && canonicalDir(dir);
      const deletedPaths = await cleanup(canonicalDir(resolvedOutputDir));
      if (!bundleDir || !deletedPaths.length) return;

      pruneRemovedEntries(bundle, bundleDir, deletedPaths);
    },
  };
};

export default cleanBuildPlugin;
