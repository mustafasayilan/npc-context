import { basename, extname } from "node:path";
import { MANIFESTS, SKIP_DIRS, SKIP_EXTENSIONS, SOURCE_EXTENSIONS } from "./constants.js";
import { runCommand } from "./platform.js";
import { walkFiles } from "./fs-utils.js";
// An application can implement cache, log or storage features in its source
// tree. Outside source trees these directories usually hold runtime data.
const runtimeDirs = new Set(["cache", "logs", "storage"]);
const sourceDirs = new Set([
    "src", "source", "sources", "app", "lib", "internal", "pkg", "modules",
    "pages", "routes", "components", "features", "services", "test", "tests", "prisma"
]);
const dataExtensions = new Set([".json", ".md", ".toml", ".xml", ".yaml", ".yml"]);
function directoryKind(directories) {
    let source = false;
    let codeOnly = false;
    for (const directory of directories) {
        if (SKIP_DIRS.has(directory))
            return "skip";
        if (runtimeDirs.has(directory)) {
            if (!source)
                return "skip";
            codeOnly = true;
        }
        if (sourceDirs.has(directory))
            source = true;
    }
    return codeOnly ? "code-only" : "normal";
}
export function isDependencyTask(task) {
    return /\b(dependenc|package|lock|npm|pnpm|yarn|pip|cargo|nuget|maven|gradle)\w*/i.test(task);
}
export function isCandidate(relativePath, dependencyTask) {
    if (/(?:^|\/)(?:CLAUDE\.local\.md|\.claude\/settings(?:\.local)?\.json|\.codex\/hooks\.json)$/iu.test(relativePath))
        return false;
    const kind = directoryKind(relativePath.split("/").slice(0, -1));
    if (kind === "skip")
        return false;
    const name = basename(relativePath);
    const lower = name.toLowerCase();
    const extension = extname(lower);
    if (kind === "code-only" && dataExtensions.has(extension))
        return false;
    if (lower.endsWith(".min.js") || lower.endsWith(".min.css")) {
        return false;
    }
    if (extension === ".lock" && !dependencyTask) {
        return false;
    }
    if (SKIP_EXTENSIONS.has(extension) && !(dependencyTask && MANIFESTS.has(name))) {
        return false;
    }
    return SOURCE_EXTENSIONS.has(extension) || MANIFESTS.has(name) || name === "AGENTS.md" || name === "CLAUDE.md";
}
export async function discoverFiles(root, task) {
    const dependencyTask = isDependencyTask(task);
    const rgArgs = ["--files", "--hidden", "--null", "--no-require-git"];
    for (const directory of [...SKIP_DIRS].sort()) {
        rgArgs.push("-g", `!**/${directory}/**`);
    }
    for (const directory of runtimeDirs)
        rgArgs.push("-g", `!${directory}/**`);
    const rg = await runCommand("rg", rgArgs, { cwd: root, timeoutMs: 20_000 });
    let files = rg.stdout.split("\0").filter(Boolean);
    if (rg.code !== 0 && rg.code !== 1) {
        const git = await runCommand("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "."], { cwd: root });
        files = git.code === 0
            ? git.stdout.split("\0").filter(Boolean)
            : await walkFiles(root, (path) => directoryKind(path.split("/")) === "skip");
    }
    const paths = process.platform === "win32" ? files.map((file) => file.replace(/\\/g, "/")) : files;
    return [...new Set(paths.filter((file) => isCandidate(file, dependencyTask)))].sort();
}
//# sourceMappingURL=discover.js.map