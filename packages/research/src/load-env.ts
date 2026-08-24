// Loading the repository's environment file, from anywhere.
//
// THE BUG THIS EXISTS TO PREVENT, because it has now been introduced twice.
// `loadEnvFile(".env.local")` resolves against the WORKING DIRECTORY. Every
// one of these scripts is invoked through an npm workspace
// (`npm run check --workspace @getech/research`), which sets the working
// directory to `packages/research` — where there is no `.env.local`. The
// resulting ENOENT was caught and ignored by design, so the scripts ran on
// whatever happened to be in the ambient environment and said nothing.
//
// The symptom was not an error. It was `openuslaw [error] DATABASE_URL is
// required` sitting in a provider report next to a `DATABASE_URL` that is
// plainly set in the file, and live provider checks quietly measuring an
// unconfigured environment for as long as anyone cares to look. A credential
// that fails to load has to be louder than one that is merely absent, because
// the first is a lie about what was tested.
//
// The file is therefore found relative to THIS MODULE — walking up to the
// repository root — and the result is reported rather than assumed.

import { existsSync } from "node:fs";
import path from "node:path";
import { loadEnvFile } from "node:process";

export type EnvLoad = { loaded: boolean; path: string | null; detail?: string };

/** Nearest ancestor directory holding a package.json with workspaces. */
function repositoryRoot(from: string): string | null {
  let current = from;
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(path.join(current, "pnpm-workspace.yaml"))) return current;
    const manifest = path.join(current, "package.json");
    if (existsSync(manifest)) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const parsed = require(manifest) as { workspaces?: unknown };
        if (parsed.workspaces) return current;
      } catch {
        /* keep walking */
      }
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
  return null;
}

/**
 * Load `.env.local` from the repository root, wherever the process started.
 *
 * Returns what happened so a caller can print it. Existing variables are NOT
 * overwritten — Node's loader leaves them alone — so a deployment injecting
 * secrets directly still wins.
 */
export function loadRepoEnv(fileName = ".env.local"): EnvLoad {
  const root = repositoryRoot(__dirname);
  if (!root) return { loaded: false, path: null, detail: "repository root not found" };
  const file = path.join(root, fileName);
  if (!existsSync(file)) return { loaded: false, path: file, detail: "file does not exist" };
  try {
    loadEnvFile(file);
    return { loaded: true, path: file };
  } catch (error) {
    return {
      loaded: false,
      path: file,
      detail: error instanceof Error ? error.message : "unreadable",
    };
  }
}
