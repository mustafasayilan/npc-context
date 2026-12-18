import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import test from "node:test";

const guides = ["README.md", "docs/tr.md", "docs/ru.md"];
const paths = guides.map((file) => resolve(file));
const topics = ["architecture", "benchmarks", "funding", "minimum-requirements", "release"];

function localize(path, lang, isGuide) {
  if (!isGuide && path === paths[0]) return resolve("docs", lang + ".md");
  const topic = topics.find((name) => path === resolve("docs", name + ".md"));
  return topic ? resolve("docs", lang, topic + ".md") : path;
}

async function outline(file) {
  const text = await readFile(file, "utf8");
  const fenced = /^```[a-z]*\n[\s\S]*?^```$/gm;
  const blocks = text.replaceAll("\r\n", "\n").match(fenced) ?? [];
  const prose = text.replaceAll("\r\n", "\n").replace(fenced, "");
  const headings = Array.from(prose.matchAll(/^(#+) /gm), (match) => match[1].length);
  const commands = Array.from(prose.matchAll(/`([^`\n]+)`/g), (match) => match[1]);
  const rows = prose.split("\n").filter((line) => line.startsWith("|"));
  const tables = rows.map((line) => line.split("|").length);
  const measurements = rows.filter((line) => /\|\s*\d/u.test(line));
  const items = Array.from(prose.matchAll(/^(-|\d+\.) /gm), (match) => match[1]);
  const links = [];
  for (const [, target] of prose.matchAll(/\]\(([^)]+)\)/gu)) {
    if (target.startsWith("https://")) links.push(target);
    else {
      const path = resolve(dirname(file), target.split("#")[0]);
      assert.ok((await stat(path)).isFile(), file + " links to " + target);
      links.push(path);
    }
  }
  // Main guides link to the other two languages, never to themselves.
  if (paths.includes(resolve(file))) links.push(resolve(file));
  return { headings, blocks, commands, tables, measurements, items, links: links.sort() };
}

for (const topic of ["README", ...topics]) {
  test(topic + " keeps examples, settings, tables and links in sync in all three languages", async () => {
    const isGuide = topic === "README";
    const original = await outline(isGuide ? guides[0] : "docs/" + topic + ".md");
    if (isGuide) {
      assert.ok(paths.every((path) => original.links.includes(path)));
      assert.ok(original.blocks.length > 0);
    }
    for (const lang of ["tr", "ru"]) {
      const file = isGuide ? "docs/" + lang + ".md" : "docs/" + lang + "/" + topic + ".md";
      const links = original.links.map((path) => localize(path, lang, isGuide)).sort();
      assert.deepEqual(await outline(file), { ...original, links }, file);
    }
  });
}

test("the CLI reports its package version and documents the commands in the guides", async () => {
  const cli = (arg) => execFileSync(process.execPath, ["dist/cli.js", arg], { encoding: "utf8" }).trim();
  const manifest = JSON.parse(await readFile("package.json", "utf8"));
  assert.equal(cli("--version"), manifest.version);
  assert.equal(cli("-v"), manifest.version);
  const help = cli("help");
  const { blocks, commands } = await outline(guides[0]);
  for (const line of [...blocks.join("\n").split("\n"), ...commands]) {
    if (!line.startsWith("npc-context ")) continue;
    const [, command] = line.split(" ");
    assert.ok(help.includes(command), command);
    for (const flag of line.match(/--[a-z-]+/gu) ?? []) assert.ok(help.includes(flag), flag);
  }
});
