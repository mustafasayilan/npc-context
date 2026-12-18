import { basename } from "node:path";
import { changedRanges } from "./git.js";
import { impactHints, localImpact } from "./impact.js";
import { prismaDeclaration, searchTerms, selectRelevantFiles, symbolIdentifiers, taskTerms } from "./rank.js";
import { roleForPath } from "./summarize.js";
export function quote(value) {
    return JSON.stringify(value)
        .replace(/[\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f]/gu, (character) => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"));
}
function bestSymbol(file, terms, identifiers, pathOnly) {
    const functions = file.symbols.filter((symbol) => symbol.kind === "function");
    const soleFunction = functions.length === 1 ? functions[0] : undefined;
    if (pathOnly)
        return soleFunction;
    const declaration = prismaDeclaration(file, identifiers);
    if (declaration)
        return declaration;
    let hint;
    let best = 0;
    for (const symbol of file.symbols) {
        const matches = [...taskTerms(symbol.name)].filter((term) => terms.has(term)).length;
        const exact = identifiers.has(symbol.name);
        if (!exact && !matches)
            continue;
        const score = (exact ? 50 : 0) + (matches ? 6 + matches : 0) + (symbol.kind === "function" ? 3 : 0);
        if (score > best) {
            best = score;
            hint = symbol;
        }
    }
    return hint ?? soleFunction;
}
function formatSymbol(symbol) {
    const end = symbol.endLine && symbol.endLine > symbol.line ? "-" + symbol.endLine : "";
    return `:${symbol.line}${end}` + (symbol.name ? " " + symbol.name : "");
}
export function reviewPriority(path) {
    switch (roleForPath(path)) {
        case "source": return 0;
        case "test":
        case "script": return 1;
        case "docs": return 3;
        default: return 2;
    }
}
export function changesOnly(task) {
    return !task || /^(?:test(?:s| et)?|review|diff|changes|incele|kontrol et|de[gğ][iı][sş]iklikleri(?: incele| kontrol et)?)[.!?]*$/iu.test(task);
}
async function editedBlocks(root, file) {
    const ranges = await changedRanges(root, file.path);
    const blocks = new Set();
    const other = [];
    for (const { start, end, deletion } of ranges) {
        const matches = file.symbols.filter((s) => s.kind !== "variable" && s.line <= end
            && (s.endLine ?? s.line) >= start + Number(deletion));
        // Top-level edits and deletions may have no enclosing declaration.
        let next = start;
        for (const symbol of matches) {
            if (symbol.line > next && other.length < 2)
                other.push({ name: "", line: next, endLine: symbol.line - 1 });
            next = Math.max(next, (symbol.endLine ?? symbol.line) + 1);
        }
        if (next <= end && other.length < 2)
            other.push({ name: "", line: next, endLine: end });
        for (const match of matches) {
            // Prefer a modified method over the enclosing class.
            if (matches.some((other) => other.line > match.line && (other.endLine ?? other.line) <= (match.endLine ?? match.line)))
                continue;
            blocks.add(match);
            if (blocks.size === 2)
                return [...blocks];
        }
    }
    return [...blocks, ...other].slice(0, 2);
}
export async function projectHints(root, files, task, git, maxFiles, forceImpact = false) {
    const terms = searchTerms(task);
    const changed = new Set(git.changedFiles);
    const edited = new Set([...changed, ...git.untrackedFiles]);
    const review = changesOnly(task);
    const lookup = /\b(?:identify|locate|find|which|where|hangi|nerede|bul)\b/iu.test(task);
    const impact = forceImpact || /(?:^|\s)(?:impact|affect|dependenc|caller|import|etki|ba[gğ][ıi]ml|[çc]a[gğ][ıi]r)/iu.test(task);
    const identifiers = symbolIdentifiers(task);
    const normalized = task.replace(/\\/gu, "/");
    const selected = review ? files.filter((file) => edited.has(file.path))
        .sort((a, b) => reviewPriority(a.path) - reviewPriority(b.path) || Number(changed.has(b.path)) - Number(changed.has(a.path)))
        .slice(0, maxFiles)
        : selectRelevantFiles(files, terms, git.changedFiles, git.untrackedFiles, maxFiles, task);
    // Keep broad searches small. Show the call graph for named targets, edits
    // and explicit impact requests, without changing the file/byte budget.
    const includeRelations = impact || (!lookup && (review || selected.some((file) => changed.has(file.path)
        || file.symbols.some((s) => s.kind !== "variable" && identifiers.has(s.name)))));
    const focus = new Map();
    const rows = await Promise.all(selected.map(async (file) => {
        const path = normalized.includes(file.path) ? file.path : basename(file.path);
        const pathOnly = normalized.includes(path) && !symbolIdentifiers(normalized.replace(path, "")).size;
        const best = bestSymbol(file, terms, identifiers, pathOnly);
        const explicit = !review && !pathOnly && best && identifiers.has(best.name);
        const affected = !explicit && changed.has(file.path) ? await editedBlocks(root, file) : [];
        let blocks = affected;
        if (best && (explicit || (!affected.length && (!review || !changed.has(file.path)))))
            blocks = [best];
        let local = "";
        if (blocks.length === 1 && blocks[0].name && includeRelations && !(pathOnly && impact)) {
            focus.set(file.path, blocks[0]);
            const { calls, usedBy } = localImpact(file, blocks[0]);
            if (calls)
                local += " calls" + formatSymbol(calls);
            if (usedBy)
                local += " used-by" + formatSymbol(usedBy);
        }
        const marker = edited.has(file.path) ? " *" : "";
        return { file, prefix: "", suffix: blocks.map(formatSymbol).join(" ") + marker, local };
    }));
    if (!includeRelations || !rows.length || maxFiles < 2 || (rows.length >= maxFiles && !impact))
        return rows;
    const primary = impact ? selected.slice(0, Math.max(1, maxFiles - 2)) : selected;
    const related = impactHints(files, primary, terms, focus);
    if (impact && related.length) {
        const paths = new Set(related.map((hint) => hint.path));
        for (let i = rows.length - 1; i >= primary.length; i--) {
            if (paths.has(rows[i].file.path))
                rows.splice(i, 1);
        }
        rows.length = Math.min(rows.length, Math.max(1, maxFiles - related.length));
    }
    for (const hint of related) {
        if (rows.length >= maxFiles)
            break;
        const file = files.find((item) => item.path === hint.path);
        if (!file)
            continue;
        const marker = edited.has(file.path) ? " *" : "";
        const location = hint.symbol ? formatSymbol(hint.symbol) : hint.line ? ":" + hint.line : "";
        rows.push({ file, prefix: hint.relation + " ", suffix: location + marker });
    }
    return rows;
}
//# sourceMappingURL=hints.js.map