import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";

const cli = resolve("dist/cli.js");
const events = ["SessionStart", "UserPromptSubmit"];

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), "npc-hook-test-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, "repo with spaces");
  const claude = join(base, "claude-config");
  const codex = join(base, "codex-config");
  for (const dir of [root, claude, codex]) await mkdir(dir);
  const env = { ...process.env, HOME: base, USERPROFILE: base, XDG_CACHE_HOME: join(base, "cache"),
    XDG_CONFIG_HOME: join(base, "config"), CODEX_HOME: codex, CLAUDE_CONFIG_DIR: claude,
    GIT_CONFIG_GLOBAL: join(base, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
  const run = (executable, args, input) => spawnSync(executable, args, {
    env, cwd: root, encoding: "utf8", input
  });
  const npc = (...args) => run(process.execPath, [cli, ...args]);
  const git = (...args) => run("git", args);
  assert.equal(git("init", "-q").status, 0);
  await writeFile(join(root, "prices.ts"), "export function calculateTotal() {\n  return 42;\n}\n");
  return { root, claude, codex, npc, git, run };
}

const read = (path) => readFile(path, "utf8");

test("Claude project setup preserves user settings, protects local files and runs compact hooks", async (t) => {
  const { root, npc, git, run } = await fixture(t);
  const directory = join(root, ".claude");
  const settings = join(directory, "settings.local.json");
  const local = join(root, "CLAUDE.local.md");
  await mkdir(directory);
  await writeFile(join(root, "CLAUDE.md"), "Team rules\n");
  await writeFile(local, "Personal rules\n");
  const other = { hooks: [{ type: "command", command: "echo ok" }] };
  await writeFile(settings, JSON.stringify({ permissions: { allow: [] }, hooks: { SessionStart: [other] } }));
  const install = () => npc("init", "--project", "--agent", "claude", "--hooks");
  const first = install();
  assert.equal(first.status, 0, first.stderr);
  const initial = await read(settings);
  assert.equal(install().status, 0);
  assert.equal(await read(settings), initial);
  assert.equal(await read(join(root, "CLAUDE.md")), "Team rules\n");
  const rules = await read(local);
  assert.match(rules, /^Personal rules/);
  assert.equal(rules.match(/npc-context:start/g).length, 1);
  const config = JSON.parse(initial);
  assert.deepEqual(config.permissions, { allow: [] });
  assert.deepEqual(config.hooks.SessionStart[0], other);
  for (const name of ["CLAUDE.local.md", ".claude/settings.local.json"]) {
    assert.equal(git("check-ignore", name).status, 0);
  }
  for (const event of events) {
    const handlers = config.hooks[event].flatMap((group) => group.hooks)
      .filter((handler) => handler.command.includes("npc-context.mjs"));
    assert.equal(handlers.length, 1);
    if (process.platform === "win32") continue;
    const input = JSON.stringify({ cwd: root, hook_event_name: event, prompt: "calculateTotal nerede? PRIVATE_PROMPT" });
    const result = run("/bin/sh", ["-c", handlers[0].command], input);
    assert.equal(result.status, 0, result.stderr);
    const response = JSON.parse(result.stdout);
    assert.equal(response.decision, undefined);
    assert.equal(response.hookSpecificOutput.hookEventName, event);
    const hint = response.hookSpecificOutput.additionalContext;
    assert.ok(Buffer.byteLength(hint) <= 320);
    assert.match(hint, event === "SessionStart" ? /prices\.ts/ : /"prices.ts":1-3 calculateTotal/);
    assert.doesNotMatch(hint, /PRIVATE_PROMPT|return 42|CLAUDE.local|settings.local/);
  }
  await assert.rejects(read(join(root, ".npc-context", "task-context.md")), { code: "ENOENT" });
  const checks = JSON.parse(npc("doctor", "--json").stdout);
  assert.ok(checks.find((check) => check.name === "Project Claude Code hooks")?.ok);
  assert.ok(checks.find((check) => check.name === "Project Claude Code instructions")?.ok);
});

test("both global installs use custom config directories and avoid duplicate registration", async (t) => {
  const { claude, codex, npc } = await fixture(t);
  await writeFile(join(codex, "AGENTS.override.md"), "Existing override\n");
  const install = () => npc("install", "--global", "--agent", "both", "--hooks", "--json");
  const res = install();
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).files.length, 4);
  assert.equal(install().status, 0);
  assert.match(await read(join(codex, "AGENTS.override.md")), /^Existing override\n/);
  assert.match(await read(join(claude, "CLAUDE.md")), /npc-context preview/);
  for (const path of [join(claude, "settings.json"), join(codex, "hooks.json")]) {
    const { hooks } = JSON.parse(await read(path));
    for (const event of events) assert.equal(hooks[event].length, 1);
  }
});

test("invalid settings and tracked project configuration stay untouched", async (t) => {
  const { root, npc, git } = await fixture(t);
  await mkdir(join(root, ".claude"));
  const settings = join(root, ".claude", "settings.local.json");
  const install = () => npc("install", "--agent", "claude", "--project", "--hooks");
  for (const value of ["broken", "[]", '{"hooks":{"UserPromptSubmit":{}}}']) {
    await writeFile(settings, value);
    assert.notEqual(install().status, 0);
    assert.equal(await read(settings), value);
    await assert.rejects(read(join(root, "CLAUDE.local.md")), { code: "ENOENT" });
  }
  await writeFile(settings, "{}");
  assert.equal(git("add", ".claude/settings.local.json").status, 0);
  assert.match(install().stderr, /tracked files/);
  assert.equal(await read(settings), "{}");
});

test("Claude context avoids Codex compatibility output and failures are non-blocking", async (t) => {
  const { root, run, npc } = await fixture(t);
  assert.equal(npc("context", "--agent", "claude", "calculateTotal").status, 0);
  assert.match(await read(join(root, ".npc-context", "task-context.md")), /calculateTotal/);
  await assert.rejects(read(join(root, ".codex-npc", "task-context.md")), { code: "ENOENT" });
  const result = run(process.execPath, [resolve("scripts/npc-context.mjs"), "UserPromptSubmit", cli], "bad JSON");
  assert.equal(result.status, 0);
  const response = JSON.parse(result.stdout);
  assert.match(response.systemMessage, /Continue with focused reads/);
  assert.equal(response.decision, undefined);
});
