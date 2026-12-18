import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { summarizeFile } from "../dist/core/summarize.js";
import { scriptDetails } from "../dist/core/ranges.js";

async function summarize(t, path, lines) {
  const root = await mkdtemp(join(tmpdir(), "npc-ranges-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, path), lines.join("\r\n"));
  return summarizeFile(root, path);
}

test("TSX ranges and references cover aliases, namespace imports, classes and shadowing", async (t) => {
  const report = await summarize(t, "client.tsx", [
    "import Button, {",
    "  load as fetchOne, unused",
    "} from './ui.js';",
    "import * as api from './api';",
    "export default class Client {",
    "  render() {",
    "    const record = fetchOne();",
    "    fetchOne(); // }",
    "    return <Button value={api.format(record, '}')} />;",
    "  }",
    "  shadow(fetchOne: () => number) { return fetchOne(); }",
    "}"
  ]);
  assert.deepEqual(report.imports, ["./ui.js", "./api"]);
  assert.deepEqual(report.symbols.slice(0, 3), [
    { name: "Client", kind: "type", line: 5, endLine: 12, isDefault: true },
    { name: "render", kind: "function", line: 6, endLine: 10 },
    { name: "shadow", kind: "function", line: 11, endLine: 11 }
  ]);
  assert.deepEqual(report.references, [
    { source: "./ui.js", name: "load", line: 7, owner: "render" },
    { source: "./ui.js", name: "default", line: 9, owner: "render" },
    { source: "./api", name: "format", line: 9, owner: "render" }
  ]);
});

test("ESM arrow ranges, dynamic imports, re-exports and named default exports", async (t) => {
  const report = await summarize(t, "load.mjs", [
    "export { parse as decode } from './parse.mjs';",
    "const load = async (",
    "  input",
    ") => {",
    "  const { read: fetch } = await import('./reader.mjs');",
    "  return fetch(input);",
    "};",
    "export default load;",
    "router.get('/load', load);"
  ]);
  assert.deepEqual(report.symbols[0], { name: "load", kind: "function", line: 2, endLine: 7, isDefault: true });
  assert.deepEqual(report.routes, ["/load"]);
  assert.deepEqual(report.imports, ["./parse.mjs", "./reader.mjs"]);
  assert.deepEqual(report.references, [
    { source: "./parse.mjs", name: "parse", line: 1, owner: "decode" },
    { source: "./reader.mjs", name: "read", line: 6, owner: "load" }
  ]);
});

test("CommonJS member uses resolve to the original module and imported name", async (t) => {
  const report = await summarize(t, "index.cjs", [
    "const tools = require('./tools');",
    "const { get: read } = require('./data');",
    "function run() { return tools.format(read()); }"
  ]);
  assert.deepEqual(report.references, [
    { source: "./tools", name: "format", line: 3, owner: "run" },
    { source: "./data", name: "get", line: 3, owner: "run" }
  ]);
});

test("TS import assignment and an anonymous default export keep their binding", async (t) => {
  const report = await summarize(t, "main.cts", [
    "import library = require('./library');",
    "export default () => {",
    "  return library.build();",
    "};"
  ]);
  assert.deepEqual(report.symbols[0], { name: "default", kind: "function", line: 2, endLine: 4, isDefault: true });
  assert.deepEqual(report.references, [{ source: "./library", name: "build", line: 3, owner: "default" }]);
});

test("incomplete scripts retain start lines without guessing the closing delimiter", async (t) => {
  const report = await summarize(t, "partial.ts", ["export function partial() {", "  return true;"]);
  assert.deepEqual(report.symbols[0], { name: "partial", kind: "function", line: 1 });
});

test("direct local calls link forward declarations and const arrows to exact lines", () => {
  const report = scriptDetails("entry.ts", [
    "import { external } from './external';",
    "start();",
    "function start() {",
    "  return finish(external());",
    "}",
    "const finish = (input: string) => normalize(input);",
    "function normalize(input: string) { return input.trim(); }",
    "class Client { run() { return start(); } }"
  ].join("\n"));
  assert.deepEqual(report.localCalls, [
    { name: "start", line: 2, targetLine: 3 },
    { name: "finish", line: 4, owner: "start", targetLine: 6 },
    { name: "normalize", line: 6, owner: "finish", targetLine: 7 },
    { name: "start", line: 8, owner: "run", targetLine: 3 }
  ]);
  assert.deepEqual(report.references, [{ source: "./external", name: "external", line: 4, owner: "start" }]);
});

test("local calls respect lexical bindings and skip indirect or ambiguous targets", () => {
  const report = scriptDetails("scope.js", [
    "function get() { return 1; }",
    "function shadow(get) { return get(); }",
    "function read() { return get(); }",
    "function nested() {",
    "  const get = () => 2;",
    "  return get();",
    "}",
    "function duplicate() {} function duplicate() {}",
    "duplicate(); api.get(); const alias = get; alias();",
    "function unstable() {} unstable = other; unstable();"
  ].join("\n"));
  assert.deepEqual(report.localCalls, [
    { name: "get", line: 3, owner: "read", targetLine: 1 },
    { name: "get", line: 6, owner: "nested", targetLine: 5 }
  ]);
  assert.deepEqual(scriptDetails("bad.ts", "function run() { run();").localCalls, []);
  assert.equal(scriptDetails("many.js", "function run() {}\n" + "run();\n".repeat(150)).localCalls.length, 128);
});

test("Python uses indentation to end the block before another definition", async (t) => {
  const report = await summarize(t, "example.py", [
    "from .helpers import clean",
    "import os as system, sys",
    "class Reader:",
    "    async def load(",
    "        self, path: str",
    "    ) -> str:",
    "        return clean(path)",
    "",
    "def run(): return Reader()"
  ]);
  assert.deepEqual(report.imports, [".helpers", "os", "sys"]);
  assert.deepEqual(report.symbols.map(({ name, line, endLine }) => [name, line, endLine]), [
    ["Reader", 3, 7], ["load", 4, 7], ["run", 9, 9]
  ]);
});
