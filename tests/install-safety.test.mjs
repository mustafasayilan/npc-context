import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const cli = resolve("dist/cli.js");
const read = (file) => readFile(file, "utf8");

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), "npc-local-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, "my project");
  await mkdir(root);
  const env = { ...process.env, HOME: base, USERPROFILE: base, XDG_CONFIG_HOME: join(base, "config"),
    XDG_CACHE_HOME: join(base, "cache"), CODEX_HOME: join(base, "codex"), CLAUDE_CONFIG_DIR: join(base, "claude"),
    GIT_CONFIG_GLOBAL: join(base, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
  const run = (file, args, cwd = root) => spawnSync(file, args, { cwd, env, encoding: "utf8" });
  const git = (...args) => run("git", args);
  const npc = (...args) => run(process.execPath, [cli, ...args]);
  const init = () => assert.equal(git("init", "-q").status, 0);
  return { base, root, run, git, npc, init };
}

test("project install from a subdirectory uses the Git root for files and excludes", async (t) => {
  const { root, init, run, git } = await fixture(t);
  init();
  const nested = join(root, "web");
  await mkdir(nested);
  const result = run(process.execPath, [cli, "init", "--project", "--agent", "both", "--hooks"], nested);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(await readdir(nested), []);
  for (const path of [".codex/hooks.json", ".npc-context/AGENTS.md", ".claude/settings.local.json", "CLAUDE.local.md"]) {
    assert.match(await read(join(root, path)), /npc-context/);
    assert.equal(git("check-ignore", path).status, 0, path);
  }
  assert.equal(git("status", "--porcelain").stdout, "");
  const doctor = run(process.execPath, [cli, "doctor", "--json"], nested);
  assert.equal(doctor.status, 0, doctor.stderr);
  const checks = JSON.parse(doctor.stdout);
  assert.equal(await realpath(checks.find((item) => item.name === "Writable project").detail), await realpath(root));
  const local = checks.filter((item) => item.name.startsWith("Project "));
  assert.equal(local.length, 4);
  assert.ok(local.every(({ ok }) => ok));
});

test("protect handles hooks installed before git init and leaves team settings visible", async (t) => {
  const { root, init, git, npc } = await fixture(t);
  const local = ".codex/hooks.json";
  const install = npc("init", "--project", "--agent", "codex", "--hooks");
  assert.equal(install.status, 0, install.stderr);
  const managed = await read(join(root, local));
  await writeFile(join(root, local), '{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"echo team"}]}]}}');
  init();
  assert.equal(npc("protect").status, 0);
  assert.equal(git("check-ignore", local).status, 1);
  await writeFile(join(root, local), managed);
  assert.equal(npc("protect").status, 0);
  assert.equal(git("check-ignore", local).status, 0);
  assert.equal(await read(join(root, local)), managed);
});

test("project setup rejects linked settings directories before writing either agent", async (t) => {
  const { base, root, init, npc } = await fixture(t);
  init();
  const target = join(base, "unrelated");
  await mkdir(target);
  const exclude = join(root, ".git", "info", "exclude");
  const original = await read(exclude);
  for (const dir of [".claude", ".codex", ".npc-context"]) {
    const linked = join(root, dir);
    await symlink(target, linked, process.platform === "win32" ? "junction" : "dir");
    const result = npc("init", "--project", "--agent", "both", "--hooks");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /regular directory/);
    assert.deepEqual(await readdir(target), []);
    assert.equal(await read(exclude), original);
    await rm(linked);
    assert.deepEqual(await readdir(root), [".git"]);
  }
});

test("protect refreshes a stale owned pre-commit path and respects hand edits", async (t) => {
  const { root, init, npc } = await fixture(t);
  init();
  const path = join(root, ".git", "hooks", "pre-commit");
  assert.equal(npc("protect").status, 0);
  const current = await read(path);
  const old = current.replace(/^exec .+$/mu, "exec '/previous/node' '/old path/dist/cli.js' 'git-check'");
  assert.notEqual(current, old);
  await writeFile(path, old);
  assert.equal(npc("protect").status, 0);
  assert.equal(await read(path), current);
  for (const custom of [old.replace("exec ", "echo team\nexec "), old.replace("cli.js", "wrapper.js")]) {
    await writeFile(path, custom);
    assert.match(npc("protect").stdout, /existing pre-commit hook/);
    assert.equal(await read(path), custom);
  }
});

test("context and benchmark outputs do not follow linked directories or files", async (t) => {
  const { base, root, npc } = await fixture(t);
  const outside = join(base, "outside");
  await mkdir(outside);
  for (const dir of [".npc-context", ".codex-npc"]) {
    const path = join(root, dir);
    await symlink(outside, path, process.platform === "win32" ? "junction" : "dir");
    assert.notEqual(npc("context", "feature").status, 0);
    assert.deepEqual(await readdir(outside), []);
    await rm(path);
  }
  if (process.platform === "win32") return;
  const report = join(outside, "private.md");
  await writeFile(report, "unchanged");
  await symlink(report, join(root, ".npc-context", "benchmark-results.md"));
  const result = npc("benchmark", "feature");
  assert.notEqual(result.status, 0);
  assert.equal(await read(report), "unchanged");
});
