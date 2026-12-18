import { posix } from "node:path";
import { taskTerms } from "./rank.js";
import type { FileSummary, ImportReference, LocalCall, SymbolHint } from "./types.js";

export interface ImpactHint {
  path: string;
  relation: "imports" | "used-by";
  symbol?: SymbolHint;
  line?: number;
}

// Index once per map. A null entry is ambiguous, e.g. ./view could refer to
// both view.tsx and view.js. Never choose a match by basename alone.
function moduleResolver(files: FileSummary[]) {
  const paths = new Map(files.map((file) => [file.path, file]));
  const stems = new Map<string, FileSummary | null>();
  for (const file of files) {
    const stem = file.path.replace(/\.(?:[cm]?[jt]sx?|json|vue|svelte)$/u, "");
    if (stem !== file.path) stems.set(stem, stems.has(stem) ? null : file);
  }

  function resolvePath(path: string): FileSummary | null | undefined {
    const exact = paths.get(path);
    if (exact) return exact;
    if (/\.[cm]?jsx?$/u.test(path)) {
      const typed = path.replace(/j(sx?)$/u, "t$1");
      const ts = paths.get(typed);
      if (!path.endsWith(".js")) return ts;
      const tsx = paths.get(typed + "x");
      return ts && tsx ? null : ts ?? tsx;
    }
    return stems.has(path) ? stems.get(path) : stems.get(posix.join(path, "index"));
  }

  function resolveAlias(directory: string, suffix: string) {
    if (suffix.split("/").includes("..") || suffix.startsWith("/")) return;
    for (let scope = directory; ; scope = posix.dirname(scope)) {
      if (paths.has(posix.join(scope, "package.json")) || paths.has(posix.join(scope, "tsconfig.json"))) {
        const local = resolvePath(posix.join(scope, suffix));
        const src = resolvePath(posix.join(scope, "src", suffix));
        if (local === null || src === null || (local && src)) return;
        return local ?? src;
      }
      if (scope === "." || scope === "/") return;
    }
  }

  return (from: string, source: string) => {
    const directory = posix.dirname(from);
    if (from.endsWith(".py")) {
      const relative = /^(\.+)([\w.]*)$/u.exec(source);
      if (!relative) return;
      const path = posix.join(directory, "../".repeat(relative[1].length - 1), relative[2].replaceAll(".", "/"));
      if (relative[2] && paths.has(path + ".py")) return paths.get(path + ".py");
      return paths.get(posix.join(path, "__init__.py"));
    }
    if (source.startsWith("@/") || source.startsWith("~/")) return resolveAlias(directory, source.slice(2));
    if (/^\.{1,2}(?:\/|$)/u.test(source)) return resolvePath(posix.join(directory, source));
  };
}

function ownsReference(symbol: SymbolHint, reference: ImportReference | LocalCall): boolean {
  if (symbol.line === symbol.endLine && reference.owner && reference.owner !== symbol.name) return false;
  if (symbol.endLine !== undefined) return symbol.line <= reference.line && reference.line <= symbol.endLine;
  return reference.owner === symbol.name || (!reference.owner && reference.line === symbol.line);
}

function isImported(symbol: SymbolHint, reference: ImportReference): boolean {
  return reference.name === "default" ? !!symbol.isDefault : reference.name === symbol.name;
}

function caller(file: FileSummary, reference: ImportReference | LocalCall): SymbolHint | undefined {
  return file.symbols.find((symbol) => symbol.name === reference.owner && ownsReference(symbol, reference));
}

export function localImpact(file: FileSummary, selected: SymbolHint) {
  let calls: SymbolHint | undefined;
  let usedBy: SymbolHint | undefined;
  for (const ref of file.localCalls ?? []) {
    if (ref.name === selected.name && ref.targetLine === selected.line) {
      const owner = caller(file, ref);
      if (owner !== selected) usedBy ??= owner;
    } else if (!calls && ownsReference(selected, ref)) {
      calls = file.symbols.find((symbol) => symbol.name === ref.name && symbol.line === ref.targetLine);
    }
    if (calls && usedBy) break;
  }
  return { calls, usedBy };
}

export function impactHints(
  files: FileSummary[],
  selected: FileSummary[],
  terms: Set<string>,
  focus: Map<string, SymbolHint> = new Map()
): ImpactHint[] {
  if (!selected.length) return [];
  const selectedPaths = new Set(selected.map((file) => file.path));
  const resolveModule = moduleResolver(files);
  const candidates: { hint: ImpactHint; score: number }[] = [];

  function overlap(value: string): number {
    let matches = 0;
    for (const word of taskTerms(value)) if (terms.has(word)) matches += 1;
    return matches;
  }

  for (const importer of files) {
    const outgoing = selectedPaths.has(importer.path);
    for (const source of importer.imports) {
      const dependency = resolveModule(importer.path, source);
      if (!dependency || selectedPaths.has(dependency.path) === outgoing) continue;
      const target = outgoing ? dependency : importer;
      const selectedSymbol = focus.get(outgoing ? importer.path : dependency.path);
      const relevant = importer.references?.filter((ref) => {
        if (ref.source !== source) return false;
        if (!selectedSymbol) return true;
        return outgoing ? ownsReference(selectedSymbol, ref) : isImported(selectedSymbol, ref);
      }) ?? [];
      // An import elsewhere in the file does not imply a dependency of this block.
      if (selectedSymbol && importer.references && !relevant.length) continue;

      const symbols = relevant.map((ref) => outgoing
        ? dependency.symbols.find((symbol) => isImported(symbol, ref))
        : caller(importer, ref));
      let symbol: SymbolHint | undefined;
      let best = -1;
      for (const match of symbols) {
        if (!match) continue;
        const score = overlap(match.name);
        if (score > best) {
          best = score;
          symbol = match;
        }
      }
      const hint: ImpactHint = { path: target.path, relation: outgoing ? "imports" : "used-by" };
      if (symbol) hint.symbol = symbol;
      else if (!outgoing && relevant.length) hint.line = relevant[0].line;
      const evidence = selectedSymbol && relevant.length ? 10 : 0;
      const penalty = target.role === "test" && !terms.has("test") && !terms.has("tests") ? 2 : 0;
      candidates.push({ hint, score: evidence + overlap(target.path) + best - penalty });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.hint.path.localeCompare(b.hint.path));
  const first = candidates[0]?.hint;
  if (!first) return [];
  const remaining = candidates.filter(({ hint }) => hint.path !== first.path);
  const second = remaining.find(({ hint }) => hint.relation !== first.relation) ?? remaining[0];
  return second ? [first, second.hint] : [first];
}
