import { randomUUID } from "node:crypto";
import { access, lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Agent, InstallScope } from "../core/types.js";
import { homePath } from "../core/platform.js";

export interface Update {
  file: string;
  previous: string;
  content: string;
}

export function configDir(root: string, scope: InstallScope, agent: Agent): string {
  if (scope === "project") return resolve(root, "." + agent);
  if (agent === "claude") return resolve(process.env.CLAUDE_CONFIG_DIR || homePath(".claude"));
  return resolve(process.env.CODEX_HOME || homePath(".codex"));
}

export async function readOptional(file: string): Promise<string> {
  try {
    const stat = await lstat(file);
    if (!stat.isFile()) throw new Error("Expected a regular file at " + file);
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
}

export async function writeUpdate({ file, previous, content }: Update): Promise<void> {
  if (content === previous) return;
  await mkdir(dirname(file), { recursive: true });
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, content, { flag: "wx", mode: 0o600 });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

function quote(input: string): string {
  const value = process.platform === "win32" ? input.replaceAll("\\", "/") : input;
  return "'" + value.replaceAll("'", "'\"'\"'") + "'";
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function settingsFile(root: string, scope: InstallScope, agent: Agent): string {
  const name = agent === "codex" ? "hooks.json" : scope === "project" ? "settings.local.json" : "settings.json";
  return resolve(configDir(root, scope, agent), name);
}

const events = ["SessionStart", "UserPromptSubmit"] as const;

function ownedHandler(handler: unknown, event: string): boolean {
  return object(handler) && handler.type === "command" && typeof handler.command === "string"
    && handler.command.includes("/npc-context.mjs' '" + event + "' ");
}

export function hasHooks(settings: unknown): boolean {
  if (!object(settings) || !object(settings.hooks)) return false;
  const hooks = settings.hooks;
  return events.every((event) => {
    const groups = hooks[event];
    return Array.isArray(groups) && groups.some((group) => object(group) && Array.isArray(group.hooks)
      && group.hooks.some((handler) => ownedHandler(handler, event)));
  });
}

export async function hookUpdate(root: string, scope: InstallScope, agent: Agent, cliPath?: string): Promise<Update> {
  const file = settingsFile(root, scope, agent);
  const previous = await readOptional(file);
  const invalid = () => new Error("Invalid hook settings in " + file);
  let config: unknown;
  try {
    config = previous.trim() ? JSON.parse(previous) : {};
  } catch {
    throw invalid();
  }
  if (!object(config)) throw invalid();
  const hooks = config.hooks ??= {};
  if (!object(hooks)) throw invalid();

  // Use this package's executable files even when the agent has a different PATH.
  const runner = fileURLToPath(new URL("../../scripts/npc-context.mjs", import.meta.url));
  const cli = await realpath(cliPath || fileURLToPath(new URL("../cli.js", import.meta.url)));
  await access(runner);
  for (const event of events) {
    const command = [process.execPath, runner, event, cli].map(quote).join(" ");
    const groups = hooks[event] ??= [];
    if (!Array.isArray(groups)) throw invalid();
    let found = false;
    for (const group of groups) {
      if (!object(group) || !Array.isArray(group.hooks)) throw invalid();
      for (const handler of group.hooks) {
        if (!ownedHandler(handler, event)) continue;
        handler.command = command;
        found = true;
      }
    }
    if (!found) {
      const matcher = agent === "codex" && event === "SessionStart" ? "^(startup|resume|clear|fork)$" : undefined;
      groups.push({ matcher, hooks: [{ type: "command", command, timeout: 12, statusMessage: "Preparing NPC Context" }] });
    }
  }
  return { file, previous, content: JSON.stringify(config, null, 2) + "\n" };
}
