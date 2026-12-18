import { join } from "node:path";
import { MANIFESTS, NPC_DIR, LEGACY_CODEX_DIR, VERSION } from "./constants.js";
import { indexFiles } from "./cache.js";
import { readTextIfExists, utcNow, writeText } from "./fs-utils.js";
import { getGitInfo } from "./git.js";
import { installProjectExcludes } from "./local-git.js";
import { detectProjectTypes } from "./summarize.js";
import { estimateTokens } from "./token-estimator.js";
import { projectHints, quote } from "./hints.js";
import type { ContextOptions, ContextResult, ProjectIndex } from "./types.js";

async function collectIndex(root: string, task: string): Promise<ProjectIndex> {
  const [{ files: summaries }, packageJson, git] = await Promise.all([
    indexFiles(root, task), readTextIfExists(join(root, "package.json")), getGitInfo(root)
  ]);
  const paths = summaries.map((file) => file.path);
  return {
    version: VERSION,
    updatedAt: utcNow(),
    root,
    projectTypes: detectProjectTypes(paths, packageJson),
    dependencyFiles: paths
      .filter((path) => MANIFESTS.has(path.split("/").at(-1) ?? ""))
      .sort(),
    files: Object.fromEntries(summaries.map((file) => [file.path, file])),
    git
  };
}

export async function buildIndex(root: string, task: string): Promise<ProjectIndex> {
  await installProjectExcludes(root);
  const index = await collectIndex(root, task);
  await writeText(join(root, NPC_DIR, "index.json"), JSON.stringify(index, null, 2));
  return index;
}

export async function createContext(options: ContextOptions): Promise<ContextResult> {
  await installProjectExcludes(options.root);
  const index = await collectIndex(options.root, options.task);
  const rows = await projectHints(options.root, Object.values(index.files), options.task, index.git, options.maxFiles ?? 4);
  const selectedFiles = rows.map((row) => row.file);
  const lines = ["# VamaoLabs NPC Context", index.projectTypes.join(", ")];
  if (index.git.branch) lines.push("Branch " + quote(index.git.branch));
  for (const { file, prefix, suffix, local } of rows) lines.push(prefix + quote(file.path) + suffix + (local ?? ""));
  if (!selectedFiles.length) lines.push("No matching files.");
  const context = lines.join("\n") + "\n";
  const contextPath = join(options.root, NPC_DIR, "task-context.md");
  await writeText(contextPath, context);

  let legacyContextPath: string | undefined;
  if (options.mirrorCodexLegacy ?? (options.agent !== "claude")) {
    legacyContextPath = join(options.root, LEGACY_CODEX_DIR, "task-context.md");
    await writeText(legacyContextPath, context);
  }

  return {
    contextPath,
    legacyContextPath,
    index,
    selectedFiles,
    estimatedContextTokens: estimateTokens(context)
  };
}
