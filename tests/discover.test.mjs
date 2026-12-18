import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { findProjectRoot, renderPreview } from "../dist/commands/preview.js";
import { discoverFiles, isCandidate } from "../dist/core/discover.js";
import { indexFiles } from "../dist/core/cache.js";

async function project(t) {
  const base = await mkdtemp(join(tmpdir(), "npc-discovery-"));
  const root = join(base, "workspace");
  const oldCache = process.env.XDG_CACHE_HOME;
  process.env.XDG_CACHE_HOME = join(base, "cache");
  t.after(async () => {
    if (oldCache === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = oldCache;
    await rm(base, { recursive: true, force: true });
  });
  await mkdir(root);
  async function put(file, source) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), source);
  }
  return { root, put };
}

const code = [
  "admin/app/api/migrations/[name]/logs/route.ts",
  "admin/app/logs/errors/page.tsx",
  "api/src/cache/profileCache.ts",
  "api/src/cache/redisClient.ts",
  "lib/storage/db.py",
  "packages/data-access/prisma/schema.prisma",
  "services/logs/view.go",
  "src/features/cache/cache.test.ts"
];
const noise = [
  ".env", ".env.prod", ".npmrc", ".cache/src/cache/dump.ts", "node_modules/pkg/src/cache/file.ts",
  "admin/.next/app/logs/page.js", "api/dist/src/cache/http.js", "admin/app/logs/dump.json",
  "admin/app/logs/error.jsonl", "api/src/cache/last.yaml", "api/src/cache/bundle.min.js",
  "api/src/cache/generated/file.ts", "api/src/cache/node_modules/client.js", "api/src/.cache/code.ts",
  "logs/request.log", "logs/replay.js", "cache/src/fake.ts", "service/cache/bundle.js", "storage/dump.sql",
  "packages/data-access/generated/schema.prisma", ".npc-context/index.json", "src/logs/old.xml"
];

test("source directories named logs, cache and storage are distinct from output and runtime data", async (t) => {
  const { root, put } = await project(t);
  for (const path of [...noise, ...code]) {
    assert.equal(isCandidate(path, false), code.includes(path), path);
    await put(path, "fixture\n");
  }
  const expected = [...code].sort();
  assert.deepEqual(await discoverFiles(root, "review"), expected);
  // Exercise the directory walker without Git or ripgrep.
  const oldPath = process.env.PATH;
  try {
    process.env.PATH = root;
    assert.deepEqual(await discoverFiles(root, "review"), expected);
  } finally {
    process.env.PATH = oldPath;
  }
});

test("ignored sources stay excluded, and new source paths reuse the existing index", async (t) => {
  const { root, put } = await project(t);
  execFileSync("git", ["init", "-q", root]);
  await put("src/core.ts", "export const answer = 42;");
  await put(".gitignore", "src/cache/ignored.ts\n");
  await put("src/cache/ignored.ts", "export function ignored() {}");
  await put("src/cache/data.json", "{}");
  assert.deepEqual((await indexFiles(root, "answer")).files.map((f) => f.path), ["src/core.ts"]);
  await put("src/cache/redisClient.ts", "export function getRedisClient() {\n  return 1;\n}");
  await put("admin/app/logs/page.tsx", "export function LogsPage() { return <main/>; }");
  await put("prisma/schema.prisma", "model User {\n  id Int @id\n}");
  const changed = await indexFiles(root, "getRedisClient");
  assert.deepEqual(changed.stats, { reused: 1, analyzed: 3, removed: 0, cache: "updated" });
  assert.equal((await indexFiles(root, "LogsPage")).stats.reused, 4);
  const lookup = (query) => renderPreview(root, query, { cwd: root });
  assert.match(await lookup("getRedisClient nerede"), /"src\/cache\/redisClient.ts":1-3 getRedisClient \*/);
  assert.match(await lookup("LogsPage nerede"), /"admin\/app\/logs\/page.tsx":1 LogsPage \*/);
  const startup = await lookup("");
  assert.match(startup, /admin\/app\/logs\/page.tsx/);
  assert.doesNotMatch(startup, /ignored|data.json/);
  await put(".gitignore", "src/cache/\n");
  const removed = await indexFiles(root, "getRedisClient");
  assert.deepEqual(removed.stats, { reused: 3, analyzed: 0, removed: 1, cache: "updated" });
});

test("Prisma queries choose the named block before similarly named client and application symbols", async (t) => {
  const { root, put } = await project(t);
  await put("schema.prisma", [
    "generator client { provider = \"prisma-client-js\" }",
    "model UserLog { id Int @id }",
    "model User {", "  id Int @id", "}",
    "enum Role {", "  GUEST", "  MEMBER", "}"
  ].join("\n"));
  await put("users/user.ts", "export function User() {}");
  await put("prismaClient.ts", "export function getPrismaClient() {}");
  assert.equal(await findProjectRoot(root), root);
  const preview = (task) => renderPreview(root, task, { cwd: root });
  for (const task of ["Prisma User modeli nerede", "user modelini güncelle", "find model User", "schema.prisma User"]) {
    assert.equal(await preview(task), 'NPC Context\n"schema.prisma":3-5 User\n');
  }
  assert.equal(await preview("Prisma Role enum"), 'NPC Context\n"schema.prisma":6-9 Role\n');
  assert.match(await preview("Prisma modelleri nerede"), /^NPC Context\n"schema\.prisma"/);
  assert.match(await preview("users/user.ts User modeli"), /"users\/user.ts":1 User/);
  assert.match(await preview("getPrismaClient nerede"), /prismaClient.ts":1 getPrismaClient/);
  await put("schema.prisma", "model User {\n  id Int @id\n  name String\n}");
  assert.equal(await preview("Prisma User modeli"), 'NPC Context\n"schema.prisma":1-4 User\n');
});
