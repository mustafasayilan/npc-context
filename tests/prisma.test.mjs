import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { detectProjectTypes, summarizeFile } from "../dist/core/summarize.js";

async function summarize(t, lines) {
  const root = await mkdtemp(join(tmpdir(), "npc-prisma-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "schema.prisma"), lines.join("\r\n"));
  return summarizeFile(root, "schema.prisma");
}

test("Prisma schema ranges ignore comments, quoted braces and escaped quotes", async (t) => {
  const report = await summarize(t, [
    "/// model Hidden { }",
    "generator client {",
    '  provider = "prisma-client-js" // }',
    "}",
    "datasource db {",
    '  url = "postgres://localhost/{ignored}"',
    "}",
    "/* enum Ghost {",
    "   // router.get('/fake',handler)",
    "   } */ model Account {",
    "  id Int @id /* } */",
    '  info String @default("escaped \\" } // /*")',
    "  type String",
    "}",
    "enum Role { ADMIN }",
    "type Address",
    "{",
    "  street String",
    "}",
    "view AccountSummary {",
    "  id Int",
    "}"
  ]);
  assert.deepEqual(report.symbols, [
    { kind: "generator", name: "client", line: 2, endLine: 4 },
    { kind: "datasource", name: "db", line: 5, endLine: 7 },
    { kind: "model", name: "Account", line: 10, endLine: 14 },
    { kind: "enum", name: "Role", line: 15, endLine: 15 },
    { kind: "type", name: "Address", line: 16, endLine: 19 },
    { kind: "view", name: "AccountSummary", line: 20, endLine: 22 }
  ]);
  assert.deepEqual(report.routes, []);
  assert.deepEqual(report.imports, []);
  assert.deepEqual(detectProjectTypes(["package.json", "db/schema.prisma"]), ["Node", "Prisma"]);
});

test("Prisma retains start lines for incomplete blocks and recovers at new headers", async (t) => {
  const report = await summarize(t, [
    "model Broken {",
    "  id Int",
    "model Recovered { }",
    "view Unexpected {",
    "  { }",
    "}",
    "model Last {",
    "  /* }"
  ]);
  assert.deepEqual(report.symbols, [
    { kind: "model", name: "Broken", line: 1 },
    { kind: "model", name: "Recovered", line: 3, endLine: 3 },
    { kind: "view", name: "Unexpected", line: 4 },
    { kind: "model", name: "Last", line: 7 }
  ]);
});

test("Prisma models remain discoverable beyond the generic line and symbol limits", async (t) => {
  const report = await summarize(t, [
    ...Array.from({ length: 150 }, (_, index) => "model Record" + index + " {}"),
    ...Array(5000).fill("//"),
    "model Last {}"
  ]);
  assert.deepEqual(report.symbols.at(-1), { kind: "model", name: "Last", line: 5151, endLine: 5151 });
});
