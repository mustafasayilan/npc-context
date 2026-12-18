import { access } from "node:fs/promises";
import { constants } from "node:fs";
import { commandExists } from "../core/platform.js";
import { getGitRoot } from "../core/git.js";
import { instructionFile } from "../install/adapters.js";
import { hasHooks, readOptional, settingsFile } from "../install/hooks.js";
import { START_MARKER, END_MARKER } from "../install/instructions.js";
async function agentChecks(root, scope, agent) {
    const label = (scope === "project" ? "Project " : "Global ") + (agent === "claude" ? "Claude Code" : "Codex");
    const config = settingsFile(root, scope, agent);
    const instructions = await instructionFile(root, scope, agent).catch(() => "");
    const contents = instructions ? await readOptional(instructions).catch(() => "") : "";
    const checks = [{
            name: label + " instructions",
            ok: contents.includes(START_MARKER) && contents.includes(END_MARKER),
            detail: instructions || "Instruction file not readable"
        }];
    try {
        const settings = await readOptional(config);
        checks.push({ name: label + " hooks", ok: !!settings && hasHooks(JSON.parse(settings)), detail: config });
    }
    catch {
        checks.push({ name: label + " hooks", ok: false, detail: "Cannot read hook settings in " + config });
    }
    return checks;
}
export async function runDoctor(root) {
    const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
    const project = (await getGitRoot(root)) || root;
    const checks = [
        {
            name: "Node.js",
            ok: nodeMajor > 18 || (nodeMajor === 18 && nodeMinor >= 18),
            detail: `Detected ${process.version}. Requires Node.js 18.18 or later.`
        },
        {
            name: "Writable project",
            ok: await access(project, constants.W_OK).then(() => true, () => false),
            detail: project
        },
        {
            name: "Git",
            ok: await commandExists("git"),
            detail: "Git is optional but recommended for branch and diff awareness."
        },
        {
            name: "ripgrep",
            ok: await commandExists("rg"),
            detail: "ripgrep is optional; NPC Context falls back to a built-in scanner."
        }
    ];
    for (const scope of ["project", "global"]) {
        for (const agent of ["codex", "claude"])
            checks.push(...await agentChecks(project, scope, agent));
    }
    return checks;
}
//# sourceMappingURL=doctor.js.map