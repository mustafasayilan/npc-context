import { runCommand } from "./platform.js";
async function git(root, args, timeoutMs = 10_000) {
    const result = await runCommand("git", ["--no-optional-locks", "-C", root, ...args], { timeoutMs });
    return result.code === 0 ? result.stdout.replace(/\r?\n$/u, "") : "";
}
export function getGitRoot(root) {
    return git(root, ["rev-parse", "--show-toplevel"]);
}
// Use new-side line numbers so hunks align with the current working copy.
export async function changedRanges(root, path) {
    const diff = await git(root, [
        "--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", "--no-color",
        "--unified=0", "--no-renames", "HEAD", "--", path
    ]);
    const ranges = [];
    for (const match of diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gmu)) {
        const start = Number(match[1]);
        const count = Number(match[2] ?? 1);
        ranges.push({ start: Math.max(1, start), end: Math.max(1, start + Math.max(0, count - 1)), deletion: count === 0 });
    }
    return ranges;
}
export async function getWorkingTreeChanges(root) {
    const status = await git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=dirty", "--", "."]);
    // Porcelain paths are always relative to the repository, even when the
    // requested project is a subdirectory. Discovery and diff use project paths.
    const prefix = status ? await git(root, ["rev-parse", "--show-prefix"]) : "";
    const records = status.split("\0");
    const changedFiles = [];
    const untrackedFiles = [];
    for (let index = 0; index < records.length - 1; index += 1) {
        const state = records[index].slice(0, 2);
        const repoPath = records[index].slice(3);
        if (/[RC]/u.test(state))
            index += 1;
        if (!repoPath.startsWith(prefix))
            continue;
        const path = repoPath.slice(prefix.length);
        if (state === "??")
            untrackedFiles.push(path);
        else
            changedFiles.push(path);
    }
    return { changedFiles, untrackedFiles };
}
export async function getGitInfo(root) {
    const gitRoot = await getGitRoot(root);
    if (!gitRoot) {
        return {
            isRepository: false,
            changedFiles: [],
            untrackedFiles: [],
            recentBranches: [],
            statusShort: []
        };
    }
    const [branch, remote, changed, untracked, branches, status] = await Promise.all([
        git(root, ["branch", "--show-current"]),
        git(root, ["remote", "get-url", "origin"]),
        git(root, ["diff", "--relative", "--name-only", "-z", "--diff-filter=ACMRTUXB", "HEAD", "--", "."]),
        git(root, ["ls-files", "-z", "--others", "--exclude-standard", "--", "."]),
        git(root, ["branch", "--sort=-committerdate", "--format=%(refname:short)"]),
        git(root, ["status", "--short", "--branch", "--", "."])
    ]);
    return {
        isRepository: true,
        root: gitRoot,
        branch: branch || "(detached)",
        remote: remote || undefined,
        changedFiles: changed.split("\0").filter(Boolean).sort(),
        untrackedFiles: untracked.split("\0").filter(Boolean).sort(),
        recentBranches: branches.split(/\r?\n/).filter(Boolean).slice(0, 8),
        statusShort: status.split(/\r?\n/).filter(Boolean).slice(0, 80)
    };
}
//# sourceMappingURL=git.js.map