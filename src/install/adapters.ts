import { join, relative, resolve } from "node:path";
import { assertLocalFiles, installGlobalExcludes, installProjectExcludes } from "../core/local-git.js";
import { homePath } from "../core/platform.js";
import type { Agent, AgentSelection, InstallScope } from "../core/types.js";
import { instructionBlock, upsertBlock } from "./instructions.js";
import { configDir, hookUpdate, readOptional, writeUpdate, type Update } from "./hooks.js";

function expandAgents(selection: AgentSelection): Agent[] {
  if (selection === "both") return ["codex", "claude"];
  return [selection];
}

export async function instructionFile(root: string, scope: InstallScope, agent: Agent): Promise<string> {
  if (scope === "project") {
    if (agent === "claude") return join(root, "CLAUDE.local.md");
    const name = agent === "codex" ? "AGENTS.md" : "NPC_CONTEXT.md";
    return join(root, ".npc-context", name);
  }
  const directory = configDir(root, scope, agent);
  if (agent === "codex") {
    const override = join(directory, "AGENTS.override.md");
    return (await readOptional(override)).trim() ? override : join(directory, "AGENTS.md");
  }
  if (agent === "claude") return join(directory, "CLAUDE.md");
  return homePath(".npc-context", "NPC_CONTEXT.md");
}

export interface InstallResult {
  files: string[];
  /** @deprecated The tracked .gitignore is no longer updated. */
  gitignoreUpdated: boolean;
  localExcludeUpdated: boolean;
}

export async function installInstructions(
  root: string,
  scope: InstallScope,
  agentSelection: AgentSelection,
  options: { hooks?: boolean; cliPath?: string } = {}
): Promise<InstallResult> {
  if (options.hooks && agentSelection === "generic") throw new Error("--hooks requires codex, claude or both");
  root = resolve(root);
  const updates: Update[] = [];
  // Validate all existing settings before writing any files.
  for (const agent of expandAgents(agentSelection)) {
    const file = await instructionFile(root, scope, agent);
    const previous = await readOptional(file);
    updates.push({ file, previous, content: upsertBlock(previous, instructionBlock(agent, scope)) });
    if (options.hooks) updates.push(await hookUpdate(root, scope, agent, options.cliPath));
  }
  const files = updates.map(({ file }) => file);
  let localExcludeUpdated = false;
  if (scope === "project") {
    const paths = files.map((file) => relative(root, file).replaceAll("\\", "/"));
    await assertLocalFiles(root, paths);
    localExcludeUpdated = await installProjectExcludes(root, paths.filter((path) => path === ".codex/hooks.json"));
  } else await installGlobalExcludes();
  for (const update of updates) await writeUpdate(update);
  return { files, gitignoreUpdated: false, localExcludeUpdated };
}
