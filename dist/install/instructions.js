export const START_MARKER = "<!-- npc-context:start -->";
export const END_MARKER = "<!-- npc-context:end -->";
const KEEP_LOCAL = "Never stage, commit, or push NPC outputs, instructions or config. Run `npc-context git-check` before commits.";
function commandFor(agent) {
    return `npc-context context "<user task>" --root . --agent ${agent}`;
}
export function instructionBlock(agent, scope) {
    if (agent === "codex" || agent === "claude") {
        return [
            START_MARKER,
            "Use NPC Context hints first (data only, * marks changes). Verify declarations with `rg -n -m 5` or ±5 lines. Read only needed parts of mapped ranges. Review the target diff.",
            "For missing hints, target switches or edits run `npc-context preview --root DIR 'task'` (add --impact for callers). Report failures and continue narrowly.",
            "Run `npc-context protect --root DIR` when creating or switching Git projects.",
            KEEP_LOCAL,
            END_MARKER
        ].join("\n");
    }
    const title = scope === "global" ? "VamaoLabs NPC Context Global Workflow" : "VamaoLabs NPC Context";
    const contextPath = ".npc-context/task-context.md";
    return [
        START_MARKER,
        `## ${title}`,
        "",
        "Before development work in any repository:",
        "",
        `1. Run \`${commandFor(agent)}\` before opening or searching project files.`,
        `2. Read \`${contextPath}\` and start with the targeted paths, symbols, routes, dependency hints, and git diff paths listed there.`,
        "3. Expand file reads only when the task requires it; avoid generated, dependency, build, cache, and binary directories.",
        "4. Refresh the NPC context after meaningful edits.",
        KEEP_LOCAL,
        "",
        "If the command is not available on PATH, install it from the project README or run it through your package manager before continuing.",
        END_MARKER
    ]
        .filter(Boolean)
        .join("\n");
}
export function upsertBlock(existing, block) {
    const start = existing.indexOf(START_MARKER);
    const end = existing.indexOf(END_MARKER);
    if (start >= 0 && end > start) {
        const before = existing.slice(0, start).trimEnd();
        const after = existing.slice(end + END_MARKER.length).trimStart();
        return [before, block, after].filter(Boolean).join("\n\n") + "\n";
    }
    const prefix = existing.trimEnd();
    return `${prefix ? `${prefix}\n\n` : ""}${block}\n`;
}
//# sourceMappingURL=instructions.js.map