import { access, readdir, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { dirname, relative } from "node:path";
import { MANIFESTS } from "../core/constants.js";
import { cacheStatus, indexFiles, type IndexStats } from "../core/cache.js";
import { isCandidate } from "../core/discover.js";
import { getGitRoot, getWorkingTreeChanges } from "../core/git.js";
import { searchTerms, symbolIdentifiers } from "../core/rank.js";
import { changesOnly, projectHints, quote, reviewPriority } from "../core/hints.js";

export async function findProjectRoot(cwd: string): Promise<string | undefined> {
  const directory = await realpath(cwd);
  const gitRoot = await getGitRoot(directory);
  if (gitRoot) return gitRoot;

  const home = await realpath(homedir()).catch(() => homedir());
  let schemaRoot: string | undefined;
  for (let current = directory; current !== home && current !== dirname(current); current = dirname(current)) {
    const entries = await readdir(current, { withFileTypes: true });
    if (entries.some((entry) => entry.isFile() &&
      (MANIFESTS.has(entry.name) || /\.(?:slnx?|csproj)$/iu.test(entry.name)))) {
      return current;
    }
    if (entries.some((entry) => entry.isFile() && /\.prisma$/iu.test(entry.name))) schemaRoot ??= current;
  }
  return schemaRoot;
}

interface PreviewOptions {
  cwd?: string;
  maxFiles?: number;
  maxBytes?: number;
  useCache?: boolean;
  onIndex?: (stats: IndexStats) => void;
  impact?: boolean;
  indexMs?: number;
}

export async function renderPreview(root: string, task: string, options: PreviewOptions = {}): Promise<string> {
  await access(root, constants.R_OK | constants.X_OK);
  const terms = searchTerms(task);
  const maxFiles = options.maxFiles ?? 4;
  const maxBytes = options.maxBytes ?? 320;
  const directory = options.cwd ? relative(options.cwd, root) : root;
  const label = directory ? `NPC Context ${quote(directory)}` : "NPC Context";
  const header = Buffer.byteLength(label) < maxBytes / 2 ? label : "NPC Context";
  let output = header + "\n";
  function addPath(path: string, suffix: string, prefix = "", local = ""): boolean {
    const row = prefix + quote(path);
    const remaining = maxBytes - Buffer.byteLength(output);
    if (Buffer.byteLength(row) + 1 > remaining) return false;
    output += row;
    if (Buffer.byteLength(row + suffix) + 1 <= remaining) {
      output += suffix;
      if (Buffer.byteLength(row + suffix + local) + 1 <= remaining) output += local;
    }
    output += "\n";
    return true;
  }

  if (!task && !options.impact) {
    if (options.useCache !== false) await cacheStatus(true).catch(() => undefined);
    const { changedFiles, untrackedFiles } = await getWorkingTreeChanges(root);
    let included = 0;
    const paths = [...changedFiles, ...untrackedFiles].filter((path) => isCandidate(path, false))
      .map((path) => ({ path, priority: reviewPriority(path) })).sort((a, b) => a.priority - b.priority);
    for (const { path } of paths) {
      if (addPath(path, " *")) included += 1;
      if (included >= Math.min(3, maxFiles)) break;
    }
    return output;
  }
  if (!changesOnly(task) && !terms.size && !task.includes(".") && symbolIdentifiers(task).size !== 1) return output;
  const [{ files: summaries, stats }, git] = await Promise.all([
    indexFiles(root, task, options.useCache, options.indexMs),
    getWorkingTreeChanges(root)
  ]);
  options.onIndex?.(stats);
  if (stats.partial) output = "NPC Context (partial)\n";
  const rows = await projectHints(root, summaries, task, git, maxFiles, options.impact);
  for (const row of rows) addPath(row.file.path, row.suffix, row.prefix, row.local);
  return output;
}
