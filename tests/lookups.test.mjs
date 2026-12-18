import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { renderPreview } from "../dist/commands/preview.js";
import { getGitInfo, getWorkingTreeChanges } from "../dist/core/git.js";

async function project(t) {
  const root = await mkdtemp(join(tmpdir(), "npc-lookup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

function preview(root, task, options = {}) {
  return renderPreview(root, task, { cwd: root, useCache: false, ...options });
}

test("an explicit project subdirectory scopes changes and keeps diff paths relative to that root", async (t) => {
  const root = await project(t);
  const git = (...args) => execFileSync("git", ["-C", root, ...args]);
  git("init", "-q");
  const api = join(root, "api server");
  await mkdir(api);
  const source = "function first() {}\nexport function second() {\n  return 1;\n}\n";
  await writeFile(join(api, "service.ts"), source);
  git("add", "api server/service.ts");
  git("-c", "user.email=test@example.invalid", "-c", "user.name=Test", "-c", "commit.gpgSign=false", "commit", "-qm", "fixture");
  await writeFile(join(api, "service.ts"), source.replace("return 1", "return 2"));
  await writeFile(join(api, "added.ts"), "export function ready() {}");
  await writeFile(join(root, "unrelated.ts"), "export function other() {}");
  const expected = { changedFiles: ["service.ts"], untrackedFiles: ["added.ts"] };
  assert.deepEqual(await getWorkingTreeChanges(api), expected);
  const info = await getGitInfo(api);
  assert.deepEqual(info.changedFiles, expected.changedFiles);
  assert.deepEqual(info.untrackedFiles, expected.untrackedFiles);
  assert.equal(await preview(api, ""), 'NPC Context\n"service.ts" *\n"added.ts" *\n');
  assert.equal(await preview(api, "review"), 'NPC Context\n"service.ts":2-4 second *\n"added.ts":1 ready *\n');
  assert.equal(await preview(api, "where is second"), 'NPC Context\n"service.ts":2-4 second *\n');
});

test("manual context preserves Unicode paths just like automatic previews", async (t) => {
  const root = await project(t);
  const git = (...args) => execFileSync("git", ["-C", root, ...args]);
  git("init", "-q");
  git("config", "core.quotePath", "true");
  const path = "ödeme hizmeti.ts";
  await writeFile(join(root, path), "export function pay() {}");
  git("add", path);
  git("-c", "user.email=test@example.invalid", "-c", "user.name=Test", "-c", "commit.gpgSign=false", "commit", "-qm", "fixture");
  await writeFile(join(root, path), "export function pay() { return 1; }");
  await writeFile(join(root, "пример.ts"), "export function example() {}");
  const expected = { changedFiles: [path], untrackedFiles: ["пример.ts"] };
  assert.deepEqual(await getWorkingTreeChanges(root), expected);
  const { changedFiles, untrackedFiles } = await getGitInfo(root);
  assert.deepEqual({ changedFiles, untrackedFiles }, expected);
});

test("file impact does not focus on an unrelated first function", async (t) => {
  const root = await project(t);
  await writeFile(join(root, "features.ts"), [
    'import { loadRecord } from "./db";',
    "export function showFeatures() {}",
    "export function saveItem() { return loadRecord(); }"
  ].join("\n"));
  await writeFile(join(root, "db.ts"), "export function loadRecord() {}");
  await writeFile(join(root, "view.ts"), 'import { saveItem } from "./features";\nexport function render() { saveItem(); }');
  const impact = await preview(root, "features.ts", { impact: true });
  assert.match(impact, /"features\.ts"\n/);
  assert.match(impact, /imports "db\.ts":1 loadRecord/);
  assert.match(impact, /used-by "view\.ts":2 render/);
  assert.doesNotMatch(impact, /showFeatures/);
  assert.equal(await preview(root, "features.ts etkileri"), impact);
  assert.equal(await preview(root, "features.ts showFeatures", { impact: true }),
    'NPC Context\n"features.ts":2 showFeatures\n');
  assert.equal(await preview(root, "db.ts"), 'NPC Context\n"db.ts":1 loadRecord\n');
  const limited = await preview(root, "features.ts", { impact: true, maxBytes: 32 });
  assert.ok(Buffer.byteLength(limited) <= 32);
});

test("exact plain and short names beat filenames while lookup keywords stay neutral", async (t) => {
  const root = await project(t);
  await writeFile(join(root, "auth.ts"), "function unrelated() {}\nexport function login() {}\nexport function go() {}");
  await writeFile(join(root, "login.ts"), "export function LoginForm() {}");
  await writeFile(join(root, "noise.ts"), "export function is() {}\nexport function where() {}");
  for (const task of ["login", "login nerede", "where is login", "find function login"]) {
    assert.equal(await preview(root, task), 'NPC Context\n"auth.ts":2 login\n');
  }
  for (const task of ["go", "go nerede", "where is go"]) {
    assert.equal(await preview(root, task), 'NPC Context\n"auth.ts":3 go\n');
  }
  assert.equal(await preview(root, "where is missing"), "NPC Context\n");
  assert.equal(await preview(root, "where is"), "NPC Context\n");
  assert.equal(await preview(root, "login.ts"), 'NPC Context\n"login.ts":1 LoginForm\n');
  await writeFile(join(root, "schema.prisma"), "model File { id Int @id }");
  assert.equal(await preview(root, "Prisma File model"), 'NPC Context\n"schema.prisma":1 File\n');
});
