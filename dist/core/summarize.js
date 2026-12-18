import { open } from "node:fs/promises";
import { constants } from "node:fs";
import { basename, extname, join } from "node:path";
import { MANIFESTS, MAX_FILE_BYTES } from "./constants.js";
import { sha1 } from "./fs-utils.js";
import { prismaSymbols } from "./prisma.js";
const SYMBOL_PATTERNS = [
    {
        kind: "type",
        pattern: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|interface|type|enum|struct|record)\s+([A-Za-z_$][\w$]*)/
    },
    {
        kind: "function",
        pattern: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/
    },
    {
        kind: "function",
        pattern: /^\s*(?:export\s+)?(?:async\s+)?def\s+([A-Za-z_$][\w$]*)/
    },
    {
        kind: "function",
        pattern: /^(?:func\s+(?:\([^)]*\)\s*)?|(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+)([A-Za-z_][\w]*)/
    },
    {
        kind: "function",
        pattern: /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|\w+)\s*=>/
    },
    {
        kind: "variable",
        pattern: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/
    },
    {
        kind: "member",
        pattern: /^(?:(?:public|private|protected|internal|static|async|override|virtual|sealed)\s+)+[\w<>,\[\]?]+\s+([A-Za-z_$][\w$]*)\s*\(/
    }
];
const ROUTE_PATTERNS = [
    /(?:app|router|server)\.(?:get|post|put|patch|delete|use)\s*\(\s*["'`]([^"'`]+)["'`]/g,
    /(?:Route|HttpGet|HttpPost|HttpPut|HttpPatch|HttpDelete)\s*\(\s*["']?([^"')]+)["']?\s*\)/g,
    /\bpath\s*:\s*["'`]([^"'`]+)["'`]/g
];
const IMPORT_PATTERNS = [
    /^\s*import\s+.*?\s+from\s+["']([^"']+)["']/,
    /^\s*import\s+["']([^"']+)["']/,
    /^\s*const\s+.+?\s*=\s*require\(["']([^"']+)["']\)/,
    /^\s*using\s+([A-Za-z0-9_.]+);/
];
function pythonEnd(lines, start) {
    const indent = lines[start].search(/\S/u);
    let end;
    let tripleQuote;
    let header = true;
    for (let index = start; index < lines.length; index++) {
        const line = lines[index];
        const content = line.trim();
        if (!tripleQuote && (!content || content.startsWith("#")))
            continue;
        if (!header && !tripleQuote && line.search(/\S/u) <= indent)
            break;
        for (const match of line.matchAll(/'''|"""/gu)) {
            if (!tripleQuote)
                tripleQuote = match[0];
            else if (tripleQuote === match[0])
                tripleQuote = undefined;
        }
        if (header) {
            if (index - start > 128 || (index !== start && line.search(/\S/u) <= indent && !content.startsWith(")")))
                return;
            if (!/\)\s*(?:->\s*[^:]+)?:|^class\s+\w+\s*:/u.test(content))
                continue;
            header = false;
        }
        end = index + 1;
    }
    return tripleQuote || header ? undefined : end;
}
async function analyzeScript(relativePath, text) {
    if (!/\.[cm]?[jt]sx?$/iu.test(relativePath))
        return;
    const { scriptDetails } = await import("./ranges.js");
    try {
        return scriptDetails(relativePath, text);
    }
    catch {
        // A partial edit or excessively nested syntax can defeat parser recovery.
        // The line scanner still supplies search hints for this file.
        return undefined;
    }
}
export function roleForPath(relativePath) {
    const lower = "/" + relativePath.toLowerCase();
    const name = basename(relativePath);
    if (MANIFESTS.has(name))
        return "manifest";
    if (lower.includes("/test/") || lower.includes("/tests/") || /\.(test|spec)\.[cm]?[jt]sx?$/.test(lower))
        return "test";
    if (lower.includes("/docs/") || lower.endsWith(".md"))
        return "docs";
    if (lower.includes("/scripts/"))
        return "script";
    if (/\.(json|ya?ml|toml|xml)$/.test(lower))
        return "config";
    return "source";
}
async function readSource(root, relativePath) {
    const fullPath = join(root, relativePath);
    try {
        const file = await open(fullPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        try {
            const info = await file.stat();
            if (!info.isFile() || info.size > MAX_FILE_BYTES)
                return undefined;
            const content = Buffer.allocUnsafe(info.size + 1);
            let length = 0;
            while (length < content.length) {
                const { bytesRead } = await file.read(content, length, content.length - length, null);
                if (!bytesRead)
                    break;
                length += bytesRead;
            }
            if (length > info.size)
                return undefined;
            const bytes = content.subarray(0, length);
            if (bytes.includes(0))
                return undefined;
            return { text: bytes.toString("utf8"), info };
        }
        finally {
            await file.close();
        }
    }
    catch {
        return undefined;
    }
}
export async function summarizeFile(root, relativePath) {
    const source = await readSource(root, relativePath);
    if (!source)
        return undefined;
    const { text, info } = source;
    const lines = text.split(/\r?\n/);
    const script = await analyzeScript(relativePath, text);
    const prisma = /\.prisma$/iu.test(relativePath) ? prismaSymbols(lines) : undefined;
    const python = relativePath.endsWith(".py");
    const declarations = [];
    const variables = [];
    const routes = [];
    const imports = [];
    for (let index = 0; !prisma && index < Math.min(lines.length, 5000); index += 1) {
        const line = lines[index].trim();
        if (!line)
            continue;
        for (const candidate of script ? [] : SYMBOL_PATTERNS) {
            const symbols = candidate.kind === "variable" ? variables : declarations;
            if (symbols.length >= 40)
                continue;
            const match = candidate.pattern.exec(line);
            if (match?.[1]) {
                const endLine = python ? pythonEnd(lines, index) : undefined;
                symbols.push({ name: match[1], line: index + 1, kind: candidate.kind, ...(endLine && { endLine }) });
                break;
            }
        }
        for (const pattern of routes.length < 30 ? ROUTE_PATTERNS : []) {
            for (const match of line.matchAll(pattern)) {
                if (match[1] && match[1].length <= 512 && routes.length < 30)
                    routes.push(match[1].trim());
            }
        }
        if (python && imports.length < 30) {
            const from = line.match(/^from\s+([\w.]+)\s+import\b/u);
            if (from)
                imports.push(from[1]);
            else if (line.startsWith("import ")) {
                for (const specifier of line.slice(7).split(",")) {
                    const module = specifier.trim().match(/^[\w.]+/u);
                    if (module)
                        imports.push(module[0]);
                }
            }
        }
        for (const pattern of !script && imports.length < 30 ? IMPORT_PATTERNS : []) {
            const match = pattern.exec(line);
            if (match?.[1] && imports.length < 30)
                imports.push(match[1].trim());
        }
    }
    return {
        path: relativePath,
        bytes: info.size,
        mtimeMs: info.mtimeMs,
        sha1: sha1(text),
        lines: lines.length,
        role: roleForPath(relativePath),
        symbols: script?.symbols ?? prisma ?? [...declarations, ...variables].slice(0, 40),
        routes: [...new Set(routes)],
        imports: script?.imports ?? [...new Set(imports)],
        ...(script && { references: script.references }),
        ...(script?.localCalls.length && { localCalls: script.localCalls }),
        snippet: lines.find((line) => line.trim().length > 0)?.trim().slice(0, 220) ?? ""
    };
}
export function detectProjectTypes(files, packageJson) {
    const names = new Set(files.map((file) => basename(file)));
    const extensions = new Set(files.map((file) => extname(file)));
    const result = [];
    if (names.has("package.json"))
        result.push("Node");
    if (names.has("pyproject.toml") || names.has("requirements.txt") || names.has("Pipfile"))
        result.push("Python");
    if (names.has("go.mod"))
        result.push("Go");
    if (names.has("Cargo.toml"))
        result.push("Rust");
    if (names.has("composer.json"))
        result.push("PHP");
    if (names.has("Gemfile"))
        result.push("Ruby");
    if (names.has("pom.xml") || names.has("build.gradle") || names.has("build.gradle.kts"))
        result.push("Java");
    if (extensions.has(".csproj") || extensions.has(".sln"))
        result.push(".NET");
    if (extensions.has(".prisma"))
        result.push("Prisma");
    if (packageJson) {
        try {
            const parsed = JSON.parse(packageJson);
            const dependencies = { ...(parsed.dependencies ?? {}), ...(parsed.devDependencies ?? {}) };
            for (const [name, label] of [
                ["next", "Next.js"],
                ["react", "React"],
                ["vue", "Vue"],
                ["svelte", "Svelte"],
                ["vite", "Vite"],
                ["express", "Express"],
                ["fastify", "Fastify"],
                ["@nestjs/core", "NestJS"]
            ]) {
                if (dependencies[name])
                    result.push(label);
            }
        }
        catch {
            // Ignore malformed package metadata; the file summary still lists it.
        }
    }
    return [...new Set(result)].sort().length ? [...new Set(result)].sort() : ["generic"];
}
//# sourceMappingURL=summarize.js.map