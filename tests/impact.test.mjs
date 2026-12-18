import assert from "node:assert/strict";
import test from "node:test";
import { impactHints } from "../dist/core/impact.js";

function file(path, imports = [], symbols = [], references = []) {
  return { path, imports, symbols, references };
}

test("impact maps the selected block to its named import and the caller using that export", () => {
  const save = { name: "save", line: 10, endLine: 20 };
  const update = { name: "update", line: 2, endLine: 7 };
  const caller = { name: "onClick", line: 40, endLine: 48 };
  const service = file("src/service.ts", ["./db.js", "./read", "./unused"], [save], [
    { source: "./db.js", name: "update", owner: "nestedCallback", line: 12 },
    { source: "./read", name: "load", owner: "read", line: 34 }
  ]);
  const files = [
    service,
    file("src/db.ts", [], [update]),
    file("src/unused.ts"),
    file("src/read.ts"),
    file("src/widgets/form.tsx", ["../service"], [{ ...caller, line: 1, endLine: 8 }, caller], [
      { source: "../service", name: "save", owner: "onClick", line: 44 }
    ]),
    file("src/other.ts", ["./service"], [], [{ source: "./service", name: "read", line: 21 }])
  ];
  const hints = impactHints(files, [service], new Set(["form"]), new Map([[service.path, save]]));
  assert.deepEqual(hints, [
    { relation: "used-by", path: "src/widgets/form.tsx", symbol: caller },
    { relation: "imports", path: "src/db.ts", symbol: update }
  ]);
  const outgoing = impactHints(files.slice(0, 4), [service], new Set(), new Map([[service.path, save]]));
  assert.deepEqual(outgoing, [{ relation: "imports", path: "src/db.ts", symbol: update }]);
});

test("default exports resolve through a package-local alias and a directory index", () => {
  const render = { name: "render", isDefault: true, line: 8, endLine: 30 };
  const view = file("web/src/view/index.tsx", [], [render]);
  const caller = { name: "showView", line: 13, endLine: 17 };
  const screen = file("web/screens/home.tsx", ["@/view"], [caller], [
    { source: "@/view", name: "default", owner: "showView", line: 14 }
  ]);
  const files = [view, screen, file("web/package.json"), file("admin/src/view/index.tsx"), file("package.json")];
  assert.deepEqual(impactHints(files, [screen], new Set()), [
    { relation: "imports", path: view.path, symbol: render }
  ]);
  assert.deepEqual(impactHints(files, [view], new Set(), new Map([[view.path, render]])), [
    { relation: "used-by", path: screen.path, symbol: caller }
  ]);
});

test("aliases stay in the nearest package and ambiguous, external or transitive matches are omitted", () => {
  const entry = file("web/entry.ts", ["~/widget", "@/shared", "@/../admin/lib", "@vendor/lib", "./same", "./child"]);
  const files = [
    entry, file("web/tsconfig.json"), file("package.json"), file("web/src/widget.ts"),
    file("web/widget.ts"), file("shared.ts"), file("admin/lib.ts"), file("web/lib.ts"),
    file("web/same.ts"), file("web/same.js"), file("web/child/index.ts", ["./leaf"]), file("web/child/leaf.ts")
  ];
  assert.deepEqual(impactHints(files, [entry], new Set()), [
    { relation: "imports", path: "web/child/index.ts" }
  ]);
});

test("avoids duplicate and already selected paths and prioritizes relevant reverse imports", () => {
  const selected = file("src/use.ts", ["./model", "./view"]);
  const other = file("src/view.ts");
  const files = [
    selected, other, file("src/model.ts", ["./use"]), file("src/landing.ts", ["./use"]),
    file("src/save.test.ts", ["./use"])
  ];
  const hints = impactHints(files, [selected, other], new Set(["save", "test"]));
  assert.deepEqual(hints, [
    { relation: "used-by", path: "src/save.test.ts" },
    { relation: "imports", path: "src/model.ts" }
  ]);
  assert.deepEqual(impactHints(files, [], new Set()), []);
});

test("Python relative imports resolve through parent packages", () => {
  const selected = file("src/app/report.py", ["..billing", ".utils", "logging"]);
  const files = [selected, file("src/app/utils.py"), file("src/billing/__init__.py"), file("logging.py")];
  const hints = impactHints(files, [selected], new Set());
  assert.deepEqual(hints.map((hint) => hint.path), ["src/app/utils.py", "src/billing/__init__.py"]);
});
