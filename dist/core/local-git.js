import { randomUUID } from "node:crypto";
import { appendFile, lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { hasHooks, readOptional } from "../install/hooks.js";
import { NPC_EXCLUDE_PATTERNS } from "./constants.js";
import { getGitRoot } from "./git.js";
import { runCommand } from "./platform.js";
const ignoreHeading = "# VamaoLabs NPC Context";
const instructionMarker = "<!-- npc-context:start -->";
async function git(root, args) {
    const result = await runCommand("git", ["-C", root, ...args]);
    if (result.code !== 0)
        throw new Error(`Git command failed: ${args[0]}`);
    return result.stdout;
}
async function appendExcludes(file, additional = []) {
    const existing = await readFile(file, "utf8").catch((error) => {
        if (error.code === "ENOENT")
            return "";
        throw error;
    });
    const lines = new Set(existing.split(/\r?\n/u));
    const missing = [...NPC_EXCLUDE_PATTERNS, ...additional].filter((pattern) => !lines.has(pattern));
    if (!missing.length)
        return false;
    await mkdir(dirname(file), { recursive: true });
    const separator = existing && !existing.endsWith("\n") ? "\n" : "";
    await appendFile(file, `${separator}${ignoreHeading}\n${missing.join("\n")}\n`);
    return true;
}
export async function installGlobalExcludes() {
    const home = homedir();
    const config = await runCommand("git", ["config", "--path", "--get", "core.excludesFile"], { cwd: home });
    if (config.code !== 0 && config.code !== 1 && config.code !== 127) {
        throw new Error("Could not resolve the global Git exclude file");
    }
    const file = config.stdout.trim()
        ? resolve(home, config.stdout.trim())
        : join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "git", "ignore");
    await appendExcludes(file);
    return file;
}
export async function assertLocalFiles(root, paths) {
    if (!await getGitRoot(root))
        return;
    const tracked = await git(root, ["--literal-pathspecs", "ls-files", "-z", "--", ...paths]);
    if (tracked)
        throw new Error("Refusing to write local settings to tracked files. Use --global or untrack: "
            + tracked.split("\0").filter(Boolean).join(", "));
}
export async function installProjectExcludes(root, additional = []) {
    if (!await getGitRoot(root))
        return false;
    const file = await git(root, ["rev-parse", "--git-path", "info/exclude"]);
    return appendExcludes(resolve(root, file.trimEnd()), additional);
}
function shellQuote(value) {
    return "'" + value.replaceAll("'", "'\"'\"'") + "'";
}
// A project can have local hooks before it becomes a Git repository. Do not
// hide ordinary team hook files that happen to use the same path.
async function localHookExcludes(root) {
    const path = ".codex/hooks.json";
    const directory = await lstat(join(root, ".codex")).catch(() => undefined);
    if (!directory?.isDirectory())
        return [];
    try {
        const content = await readOptional(join(root, path));
        if (!content || !hasHooks(JSON.parse(content)))
            return [];
    }
    catch {
        return [];
    }
    const tracked = await git(root, ["--literal-pathspecs", "ls-files", "-z", "--", path]);
    return tracked ? [] : [path];
}
// Require the exact generated form, down to the Node and CLI basenames.
// The comment alone cannot establish ownership of a customized hook.
const managedHook = /^#!\/bin\/sh\n# NPC Context local pre-commit check\nexec '(?:[^'\r\n]|'"'"')*[/\\]node(?:\.exe)?' '(?:[^'\r\n]|'"'"')*[/\\]cli\.js' 'git-check'\n$/u;
async function refreshManagedHook(path, script) {
    const info = await lstat(path);
    if (!info.isFile() || info.nlink !== 1 || (process.platform !== "win32" && !(info.mode & 0o111)))
        return false;
    const existing = await readFile(path, "utf8");
    if (existing === script)
        return true;
    if (!managedHook.test(existing))
        return false;
    const temp = path + "." + randomUUID() + ".tmp";
    try {
        await writeFile(temp, script, { flag: "wx", mode: info.mode & 0o777 });
        await rename(temp, path);
    }
    finally {
        await rm(temp, { force: true });
    }
    return true;
}
export async function protectProject(root, cli) {
    const gitRoot = await getGitRoot(root);
    if (!gitRoot)
        return "No Git repository detected.";
    await installProjectExcludes(gitRoot, await localHookExcludes(gitRoot));
    const customHooks = await runCommand("git", ["config", "--get", "core.hooksPath"], { cwd: gitRoot });
    if (customHooks.code === 0)
        return "Local NPC excludes are active. Run npc-context git-check alongside the configured Git hooks.";
    if (customHooks.code !== 1)
        throw new Error("Could not resolve Git's hook configuration");
    const path = resolve(gitRoot, (await git(gitRoot, ["rev-parse", "--git-path", "hooks/pre-commit"])).trimEnd());
    const command = [process.execPath, await realpath(cli), "git-check"].map(shellQuote).join(" ");
    const script = `#!/bin/sh\n# NPC Context local pre-commit check\nexec ${command}\n`;
    await mkdir(dirname(path), { recursive: true });
    try {
        await writeFile(path, script, { flag: "wx", mode: 0o755 });
    }
    catch (error) {
        if (error.code !== "EEXIST")
            throw error;
        if (!await refreshManagedHook(path, script)) {
            return "Local NPC excludes are active. Run npc-context git-check alongside the existing pre-commit hook.";
        }
    }
    return "Local NPC excludes and the pre-commit check are active.";
}
export async function stagedNpcFiles(root) {
    const paths = (await git(root, [
        "diff", "--cached", "--name-only", "--no-relative", "-z", "--diff-filter=ACMRTUXB", "--"
    ])).split("\0").filter(Boolean);
    const violations = [];
    for (const path of paths) {
        const segments = path.split("/");
        if (segments.some((segment) => [".npc-context", ".codex-npc"].includes(segment.toLowerCase()))
            || /(?:^|\/)npc-context\/[a-f0-9]{64}\.json\.gz(?:\.[a-f0-9-]{36}\.tmp)?$/iu.test(path)
            || basename(path).toLowerCase() === "npc_context.md"
            || /(?:^|\/)\.(?:claude|codex)\/hooks\/npc-context\.mjs$/iu.test(path)) {
            violations.push(path);
        }
        else if (/^(?:AGENTS(?:\.override)?\.md|CLAUDE(?:\.local)?\.md|\.gitignore)$/iu.test(basename(path))
            || /(?:^|\/)\.(?:codex|claude)\/(?:hooks\.json|config\.toml|settings(?:\.local)?\.json)$/iu.test(path)) {
            const pattern = basename(path) === ".gitignore" ? ignoreHeading
                : /\.(?:json|toml)$/iu.test(path) ? "npc-context.mjs" : instructionMarker;
            const result = await runCommand("git", [
                "-C", root, "grep", "--cached", "--quiet", "--fixed-strings", "-e", pattern, "--", `:(top,literal)${path}`
            ]);
            if (result.code === 0)
                violations.push(path);
            else if (result.code !== 1)
                throw new Error("Could not check staged agent instructions");
        }
    }
    return violations;
}
//# sourceMappingURL=local-git.js.map