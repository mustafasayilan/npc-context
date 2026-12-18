import assert from "node:assert/strict";
import test from "node:test";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createContext, installInstructions, runBenchmark } from "../dist/index.js";
import { estimateTokens } from "../dist/core/token-estimator.js";
import { scoreFile, taskTerms } from "../dist/core/rank.js";
import { getWorkingTreeChanges } from "../dist/core/git.js";
import { renderPreview } from "../dist/commands/preview.js";

// Synthetic projects must never age out the user's real cache entries.
const testCache = await mkdtemp(join(tmpdir(), "npc-tests-cache-"));
process.env.XDG_CACHE_HOME = testCache;
test.after(() => rm(testCache, { recursive: true, force: true }));

function posixPath(value) {
  return value.replace(/\\/g, "/");
}

async function fixtureCopy() {
  const target = await mkdtemp(join(tmpdir(), "npc-context-"));
  await cp(resolve("tests/fixtures/sample-repo"), target, { recursive: true });
  return target;
}

test("estimateTokens returns a stable local estimate", () => {
  assert.equal(estimateTokens(""), 0);
  assert.ok(estimateTokens("hello world ".repeat(100)) > 100);
});

test("createContext writes primary and Codex compatibility context", async () => {
  const root = await fixtureCopy();
  try {
    const result = await createContext({ root, task: "add a simple settings panel" });
    assert.ok(posixPath(result.contextPath).endsWith(".npc-context/task-context.md"));
    assert.ok(posixPath(result.legacyContextPath ?? "").endsWith(".codex-npc/task-context.md"));
    assert.ok(result.selectedFiles.some((file) => file.path.includes("settings")));
    const context = await readFile(result.contextPath, "utf8");
    assert.match(context, /VamaoLabs NPC Context/);
    assert.match(context, /src\/settings.ts/);
    await assert.rejects(readFile(join(root, ".gitignore"), "utf8"), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("installInstructions keeps agent rules local and preserves team instructions", async () => {
  const root = await fixtureCopy();
  try {
    await writeFile(join(root, "AGENTS.md"), "Existing project instructions.\n");
    const result = await installInstructions(root, "project", "both");
    assert.equal(result.files.length, 2);
    assert.match(await readFile(join(root, ".npc-context", "AGENTS.md"), "utf8"), /npc-context preview/);
    assert.match(await readFile(join(root, "CLAUDE.local.md"), "utf8"), /Never stage, commit, or push/);
    assert.equal(await readFile(join(root, "AGENTS.md"), "utf8"), "Existing project instructions.\n");
    await assert.rejects(readFile(join(root, "CLAUDE.md"), "utf8"), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("runBenchmark reports token savings", async () => {
  const root = await fixtureCopy();
  try {
    const result = await runBenchmark(root, "add a simple settings panel");
    assert.ok(result.baselineEstimatedTokens > result.npcContextEstimatedTokens);
    assert.ok(result.estimatedSavingsPercent > 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("preview resolves a non-Git project, accepts stdin, and writes no project files", async () => {
  const root = await fixtureCopy();
  try {
    await writeFile(join(root, "src", "private.ts"), '// DO_NOT_PRINT_SOURCE\nexport const value = 42;\n');
    await mkdir(join(root, "src", "node_modules"));
    await writeFile(join(root, "src", "node_modules", "private-settings.ts"), "export const privateSettings = 1;\n");
    await writeFile(join(root, "src", "private-binary.ts"), Buffer.from("private\0settings"));
    await writeFile(join(root, "src", "private-oversized.ts"), Buffer.alloc(350001, 32));
    const before = await readdir(root, { recursive: true });
    const result = spawnSync(process.execPath, [
      resolve("dist/cli.js"), "preview", "--project-only", "--stdin", "--root", join(root, "src")
    ], { input: "private settings DO_NOT_ECHO_PROMPT", encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /NPC Context/);
    assert.match(result.stdout, /src\/settings\.ts/);
    assert.match(result.stdout, /src\/private\.ts/);
    assert.doesNotMatch(result.stdout, /DO_NOT_PRINT_SOURCE|DO_NOT_ECHO_PROMPT|node_modules|private-(?:binary|oversized)/);
    assert.deepEqual(await readdir(root, { recursive: true }), before);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("ranking matches commit as a word without confusing it with committee", () => {
  const terms = taskTerms("Git'e commit");
  const summary = {
    role: "source", snippet: "", routes: [], imports: [], symbols: [], bytes: 0, mtimeMs: 0, sha1: "", lines: 0
  };
  const none = new Set();
  assert.ok(scoreFile({ ...summary, path: "commitPolicy.ts" }, terms, none, none) > 0);
  assert.equal(scoreFile({ ...summary, path: "committeeMeetings.ts" }, terms, none, none), 0);
  assert.deepEqual([...taskTerms("API key doğrulaması için ApiKeyHandler")],
    ["api", "key", "dogrulamasi", "handler"]);
});

test("preview drops unrelated suggestions and finds Turkish queries and explicit targets", async (t) => {
  const root = await fixtureCopy();
  t.after(() => rm(root, { recursive: true, force: true }));
  const noise = Array.from({ length: 6 }, (_, index) => join(root, "src", "widget-" + index + ".ts"));
  for (const path of noise) await writeFile(path, "const token = 42;\n");
  await writeFile(join(root, "src", "bearer-token.md"), "bearer token\n");
  const variables = Array.from({ length: 45 }, (_, index) => "const value" + index + " = 0;");
  await writeFile(join(root, "src", "auth.ts"), [...variables,
    "export const requireAuth = () => verifyApiKey();"].join("\n"));
  await writeFile(join(root, "src", "api-key-form.tsx"), "export function ApiKeyForm() {}\n");

  for (const prompt of ["devam et", "implement the plan", "token kullanımını minimuma indirmek", "unknownTopic"]) {
    assert.equal(await renderPreview(root, prompt, { cwd: root }), "NPC Context\n");
  }
  for (const prompt of ["API anahtarı doğrulaması", "requireAuth", "check src/auth.ts"]) {
    const map = await renderPreview(root, prompt);
    assert.match(map, /"src\/auth\.ts":46 requireAuth/);
    assert.doesNotMatch(map, /widget|package\.json/);
  }
  const form = await renderPreview(root, "API anahtarı oluşturma formu", { maxFiles: 1 });
  assert.match(form, /api-key-form\.tsx":1 ApiKeyForm/);
  assert.equal(form.trim().split("\n").length, 2);
  assert.equal((await runBenchmark(root, "unknownTopic")).estimatedSavingsPercent, 0);
});

test("preview respects byte limits, reflects edits, and keeps multi-byte paths intact", async (t) => {
  const root = await fixtureCopy();
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, "src", "ödeme.ts");
  await writeFile(file, "export function hesapla() {}\n");
  const preview = () => renderPreview(root, "src/ödeme.ts", { maxBytes: 48, cwd: root });
  const initial = await preview();
  assert.ok(Buffer.byteLength(initial) <= 48);
  assert.match(initial, /ödeme\.ts":1 hesapla/);
  await writeFile(file, "\nexport function hesapla() {}\n");
  assert.match(await preview(), /ödeme\.ts":2 hesapla/);
  const limited = await renderPreview(root, "src/ödeme.ts", { maxBytes: 32, cwd: root });
  assert.ok(Buffer.byteLength(limited) <= 32);
  assert.equal(JSON.parse(limited.trim().split("\n")[1]), "src/ödeme.ts");
});

test("startup uses only local changes and ignores generated output", async (t) => {
  if (spawnSync("git", ["--version"]).status !== 0) return t.skip("Git required");
  const root = await mkdtemp(join(tmpdir(), "npc-start-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal(spawnSync("git", ["init", "-q", root]).status, 0);
  const startup = () => renderPreview(root, "", { cwd: root });
  assert.equal(await startup(), "NPC Context\n");
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist", "bundle.js"), "const generated = true;");
  await writeFile(join(root, ".env"), "PRIVATE=value");
  await writeFile(join(root, "report.ts"), "export function readReport() {}");
  assert.equal(await startup(), 'NPC Context\n"report.ts" *\n');
  assert.equal(await renderPreview(root, "review", { cwd: root }), 'NPC Context\n"report.ts":1 readReport *\n');
  assert.equal(await renderPreview(root, "unknownTopic", { cwd: root }), "NPC Context\n");
});

test("project protection ignores NPC artifacts and blocks a forced staged file and instruction block", async (t) => {
  if (spawnSync("git", ["--version"]).status !== 0) return t.skip("Git is required for the hook test");
  const root = await fixtureCopy();
  const runGit = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  const runNpc = (...args) => spawnSync(process.execPath, [resolve("dist/cli.js"), ...args], { cwd: root, encoding: "utf8" });
  try {
    assert.equal(runGit("init", "-q").status, 0);
    assert.equal(runNpc("protect").status, 0);
    const context = await createContext({ root, task: "settings" });
    const artifact = ".npc-context/task-context.md";
    assert.equal(posixPath(context.contextPath).endsWith(artifact), true);
    assert.equal(runGit("-c", "core.excludesFile=", "check-ignore", artifact).status, 0);
    const cachePath = "cache/npc-context/" + "f".repeat(64) + ".json.gz";
    for (const candidate of [cachePath, cachePath + "." + "a".repeat(36) + ".tmp"]) {
      assert.equal(runGit("-c", "core.excludesFile=", "check-ignore", candidate).status, 0);
    }
    assert.equal(runGit("add", "-f", artifact).status, 0);
    assert.equal(runNpc("git-check").status, 1);
    const commit = runGit("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "example");
    assert.notEqual(commit.status, 0);
    assert.match(commit.stderr, /NPC Context is local only/);
    assert.equal(runGit("rm", "--cached", artifact).status, 0);

    await writeFile(join(root, "AGENTS.md"), "Ordinary instructions\n");
    assert.equal(runGit("add", "AGENTS.md").status, 0);
    assert.equal(runNpc("git-check").status, 0);
    await writeFile(join(root, "AGENTS.md"), "Edited in the working tree\n");
    assert.ok((await getWorkingTreeChanges(root)).changedFiles.includes("AGENTS.md"));
    await writeFile(join(root, "AGENTS.md"), "<!-- npc-context:start -->\nlocal instructions\n");
    assert.equal(runGit("add", "AGENTS.md").status, 0);
    assert.match(runNpc("git-check").stderr, /AGENTS\.md/);
    assert.match(await readFile(join(root, ".git", "info", "exclude"), "utf8"), /\.npc-context\//);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
