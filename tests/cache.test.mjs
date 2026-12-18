import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, truncate, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { renderPreview } from "../dist/commands/preview.js";
import { cacheStatus, indexFiles } from "../dist/core/cache.js";

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), "npc-cache-"));
  const root = join(base, "repo");
  const previous = process.env.XDG_CACHE_HOME;
  process.env.XDG_CACHE_HOME = join(base, "cache");
  t.after(async () => {
    if (previous === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = previous;
    await rm(base, { recursive: true, force: true });
  });
  await mkdir(root);
  await writeFile(join(root, "package.json"), "{}");
  return { root, base, dir: (await cacheStatus()).directory };
}

test("persistent index is prompt-independent, incremental and stores no source snippets", async (t) => {
  const { root, dir } = await fixture(t);
  const file = join(root, "app.ts");
  await writeFile(file, "// SOURCE_PRIVATE\nexport function oldName() {}\n");
  const cold = await indexFiles(root, "TASK_PRIVATE");
  assert.deepEqual(cold.stats, { analyzed: 2, reused: 0, removed: 0, cache: "updated" });
  const [name] = await readdir(dir);
  const path = join(dir, name);
  const index = gunzipSync(await readFile(path)).toString("utf8");
  assert.doesNotMatch(index, /SOURCE_PRIVATE|TASK_PRIVATE/);
  assert.match(index, /oldName/);
  if (process.platform !== "win32") assert.equal((await stat(path)).mode & 0o077, 0);
  const warm = await indexFiles(root, "UNRELATED");
  assert.deepEqual(warm.files, cold.files);
  assert.deepEqual(warm.stats, { analyzed: 0, reused: 2, removed: 0, cache: "hit" });
  const info = await stat(file);
  await writeFile(file, "// SOURCE_PRIVATE\nexport function newName() {}\n");
  await utimes(file, info.atime, info.mtime);
  const update = await indexFiles(root, "newName");
  assert.deepEqual(update.stats, { analyzed: 1, reused: 1, removed: 0, cache: "updated" });
  assert.equal(update.files[0].symbols[0].name, "newName");
  await rename(file, join(root, "other.ts"));
  const moved = await indexFiles(root, "newName");
  assert.deepEqual(moved.stats, { analyzed: 1, reused: 1, removed: 1, cache: "updated" });
  await rm(join(root, "other.ts"));
  const deleted = await indexFiles(root, "newName");
  assert.deepEqual(deleted.stats, { analyzed: 0, reused: 1, removed: 1, cache: "updated" });
  assert.doesNotMatch(gunzipSync(await readFile(path)).toString("utf8"), /newName/);
  assert.deepEqual(await readdir(dir), [name]);
});

test("cache bypass, project isolation, broken snapshots and concurrent writers", async (t) => {
  const { root, base, dir } = await fixture(t);
  assert.equal((await indexFiles(root, "task", false)).stats.cache, "skipped");
  assert.equal((await cacheStatus()).projects, 0);
  await Promise.all(Array.from({ length: 4 }, () => indexFiles(root, "task")));
  assert.equal((await indexFiles(root, "task")).stats.cache, "hit");
  const names = await readdir(dir);
  assert.equal(names.length, 1);
  for (const invalid of ["truncated", gzipSync('{"version":-1,"entries":[]}')]) {
    await writeFile(join(dir, names[0]), invalid);
    assert.equal((await indexFiles(root, "task")).stats.analyzed, 1);
  }
  const second = join(base, "second");
  await mkdir(second);
  await writeFile(join(second, "package.json"), "{}");
  assert.equal((await indexFiles(second, "task")).stats.analyzed, 1);
  assert.equal((await cacheStatus()).projects, 2);
  process.env.XDG_CACHE_HOME = join(second, "package.json");
  assert.deepEqual((await indexFiles(root, "task")).stats, { analyzed: 1, reused: 0, removed: 0, cache: "skipped", persisted: 0 });
});

test("pruning bounds total disk use and expires only inactive, owned files", async (t) => {
  const { dir, root } = await fixture(t);
  await mkdir(dir, { recursive: true });
  const put = async (name, age, size = 1) => {
    const path = join(dir, name);
    await writeFile(path, "x");
    await truncate(path, size);
    const old = new Date(Date.now() - age);
    await utimes(path, old, old);
    return path;
  };
  const day = 86400_000;
  const key = (n) => n.toString(16).padStart(64, "0") + ".json.gz";
  const spare = await put("unrelated.txt", 400 * day);
  const stale = await put(key(1), 61 * day);
  const abandoned = await put(key(2) + "." + "a".repeat(36) + ".tmp", day);
  const active = await put(key(3) + "." + "b".repeat(36) + ".tmp", 1000);
  if (process.platform !== "win32") await symlink(spare, join(dir, key(4)));
  assert.equal((await cacheStatus()).projects, 1);
  await renderPreview(root, "");
  for (const path of [stale, abandoned]) await assert.rejects(stat(path), { code: "ENOENT" });
  assert.equal(await readFile(active, "utf8"), "x");
  assert.equal(await readFile(spare, "utf8"), "x");
  if (process.platform !== "win32") assert.equal(await readFile(join(dir, key(4)), "utf8"), "x");
  for (let i = 5; i <= 9; i++) await put(key(i), day * i, 15 * 1024 * 1024);
  await put(key(10), 1000, 17 * 1024 * 1024);
  const result = await cacheStatus(true);
  assert.equal(result.removed, 2);
  assert.equal(result.projects, 4);
  assert.ok(result.bytes <= result.maxTotalBytes);
  for (const i of [9, 10]) await assert.rejects(stat(join(dir, key(i))), { code: "ENOENT" });
});

test("an expired project is rebuilt on next use and a warm read renews retention", async (t) => {
  const { dir, root } = await fixture(t);
  await indexFiles(root, "one");
  const path = join(dir, (await readdir(dir))[0]);
  const age = async (days) => {
    const old = new Date(Date.now() - days * 86400_000);
    await utimes(path, old, old);
  };
  await age(29);
  assert.equal((await indexFiles(root, "two")).stats.cache, "hit");
  assert.ok(Date.now() - (await stat(path)).mtimeMs < 60000);
  await age(31);
  assert.equal((await indexFiles(root, "three")).stats.cache, "updated");
});

test("the hook can resume a partial index and avoids rewriting it for binary candidates", async (t) => {
  const { root, dir } = await fixture(t);
  await Promise.all(Array.from({ length: 70 }, (_, i) => writeFile(join(root, "file" + i + ".ts"),
    "export function runJob" + i + "() {}")));
  const scan = () => indexFiles(root, "runJob30", true, 0);
  const first = await scan();
  assert.equal(first.stats.partial, true);
  assert.equal(first.stats.analyzed, 32);
  let second;
  const output = await renderPreview(root, "runJob30", { indexMs: 0, onIndex: (value) => { second = value; } });
  assert.match(output, /^NPC Context \(partial\)/);
  assert.equal(second.reused, 32);
  assert.equal(second.analyzed, 32);
  const last = await scan();
  assert.equal(last.stats.partial, undefined);
  assert.equal(last.stats.reused, 64);
  assert.equal(last.files.length, 71);
  await writeFile(join(root, "z.ts"), Buffer.from([0, 1, 2]));
  assert.equal((await scan()).stats.cache, "hit");
  assert.equal((await readdir(dir)).length, 1);
});

test("same-file calls and top-level uses are precise and a lookup stays small", async (t) => {
  const { root } = await fixture(t);
  await writeFile(join(root, "prices.ts"), [
    "function roundPrice(n: number) { return Math.round(n); }",
    "export function computePrice() {",
    "  return roundPrice(0.5);",
    "}",
    "const renderPrice = () => computePrice();"
  ].join("\n"));
  await writeFile(join(root, "index.ts"), 'import { computePrice } from "./prices";\ncomputePrice();');
  const preview = (task, opts) => renderPreview(root, task, { cwd: root, ...opts });
  assert.equal(await preview("computePrice nerede"), 'NPC Context\n"prices.ts":2-4 computePrice\n');
  const result = await preview("computePrice etkileri");
  assert.match(result, /computePrice calls:1 roundPrice used-by:5 renderPrice/);
  assert.match(result, /used-by "index.ts":2/);
  assert.equal(await preview("computePrice", { maxBytes: 50 }), 'NPC Context\n"prices.ts":2-4 computePrice\n');
});

test("preview updates the actual changed block, relevant import and caller using one new parse", async (t) => {
  const { root } = await fixture(t);
  const git = (...args) => execFileSync("git", ["-C", root, ...args]);
  git("init", "-q");
  const path = join(root, "service.ts");
  const source = [
    'import { updateItem } from "./db.js";',
    'export function other() { return 1; }',
    'export const saveItem = () => {',
    '  return updateItem(2);',
    '};',
    ''
  ].join("\n");
  await writeFile(path, source);
  await writeFile(join(root, "db.ts"), "export function updateItem(n: number) {\n  return n;\n}\n");
  await writeFile(join(root, "form.ts"), 'import { saveItem } from "./service";\nfunction onSave() {\n  return saveItem();\n}\n');
  git("add", "service.ts", "db.ts", "form.ts", "package.json");
  git("-c", "user.email=test@example.invalid", "-c", "user.name=Test", "-c", "commit.gpgSign=false", "commit", "-qm", "fixture");
  const preview = (task, opts) => renderPreview(root, task, { cwd: root, ...opts });
  assert.equal(await preview("where is saveItem"), 'NPC Context\n"service.ts":3-5 saveItem\n');
  const impact = await preview("where is saveItem", { impact: true });
  assert.match(impact, /imports "db.ts":1-3 updateItem/);
  assert.match(impact, /used-by "form.ts":2-4 onSave/);
  assert.doesNotMatch(impact, /other/);
  await writeFile(path, source.replace("return updateItem(2);", "const n = 3;\n  return updateItem(n);"));
  let stats;
  const changed = await preview("review", { onIndex: (result) => { stats = result; } });
  assert.deepEqual(stats, { analyzed: 1, reused: 3, removed: 0, cache: "updated" });
  assert.match(changed, /"service.ts":3-6 saveItem \*/);
  assert.match(changed, /used-by "form.ts":2-4 onSave/);
  assert.doesNotMatch(changed, /other/);
  assert.ok(Buffer.byteLength(changed) <= 320);
  await writeFile(join(root, "README.md"), "Example");
  assert.equal(await preview("", { maxFiles: 1 }), 'NPC Context\n"service.ts" *\n');
  assert.equal(await preview("değişiklikleri incele", { maxFiles: 1 }), 'NPC Context\n"service.ts":3-6 saveItem *\n');
  await writeFile(path, source + "saveItem();\nsaveItem();");
  assert.equal(await preview("review", { maxFiles: 1 }), 'NPC Context\n"service.ts":6-7 *\n');
  await writeFile(path, source.replace("};", "}; // end") + "saveItem();\nsaveItem();");
  assert.equal(await preview("review", { maxFiles: 1 }), 'NPC Context\n"service.ts":3-5 saveItem :6-7 *\n');
});
