import { lstat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { getGitRoot } from "../core/git.js";
import { assertLocalFiles, installGlobalExcludes, installProjectExcludes } from "../core/local-git.js";
import { homePath } from "../core/platform.js";
import { instructionBlock, upsertBlock } from "./instructions.js";
import { configDir, hookUpdate, readOptional, settingsFile, writeUpdate } from "./hooks.js";
function expandAgents(selection) {
    if (selection === "both")
        return ["codex", "claude"];
    return [selection];
}
// Project files live at the root or one level below it. Never follow a
// project-supplied directory link while reading or writing local settings.
async function checkParent(root, file) {
    const directory = dirname(file);
    if (directory === root)
        return;
    const stat = await lstat(directory).catch((error) => {
        if (error.code !== "ENOENT")
            throw error;
    });
    if (stat && !stat.isDirectory())
        throw new Error("Expected a regular directory at " + directory);
}
export async function instructionFile(root, scope, agent) {
    if (scope === "project") {
        if (agent === "claude")
            return join(root, "CLAUDE.local.md");
        const name = agent === "codex" ? "AGENTS.md" : "NPC_CONTEXT.md";
        return join(root, ".npc-context", name);
    }
    const directory = configDir(root, scope, agent);
    if (agent === "codex") {
        const override = join(directory, "AGENTS.override.md");
        return (await readOptional(override)).trim() ? override : join(directory, "AGENTS.md");
    }
    if (agent === "claude")
        return join(directory, "CLAUDE.md");
    return homePath(".npc-context", "NPC_CONTEXT.md");
}
export async function installInstructions(root, scope, agentSelection, options = {}) {
    if (options.hooks && agentSelection === "generic")
        throw new Error("--hooks requires codex, claude or both");
    root = resolve(root);
    if (scope === "project")
        root = (await getGitRoot(root)) || root;
    const updates = [];
    // Validate all existing settings before writing any files.
    for (const agent of expandAgents(agentSelection)) {
        const file = await instructionFile(root, scope, agent);
        if (scope === "project") {
            await checkParent(root, file);
            if (options.hooks)
                await checkParent(root, settingsFile(root, scope, agent));
        }
        const previous = await readOptional(file);
        updates.push({ file, previous, content: upsertBlock(previous, instructionBlock(agent, scope)) });
        if (options.hooks)
            updates.push(await hookUpdate(root, scope, agent, options.cliPath));
    }
    const files = updates.map(({ file }) => file);
    let localExcludeUpdated = false;
    if (scope === "project") {
        const paths = files.map((file) => relative(root, file).replaceAll("\\", "/"));
        await assertLocalFiles(root, paths);
        localExcludeUpdated = await installProjectExcludes(root, paths.filter((path) => path === ".codex/hooks.json"));
    }
    else
        await installGlobalExcludes();
    for (const update of updates)
        await writeUpdate(update);
    return { files, gitignoreUpdated: false, localExcludeUpdated };
}
//# sourceMappingURL=adapters.js.map