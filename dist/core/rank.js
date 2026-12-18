import { basename, extname } from "node:path";
const STOP_WORDS = new Set([
    "about",
    "after",
    "and",
    "bir",
    "bul",
    "bug",
    "can",
    "code",
    "cite",
    "current",
    "change",
    "devam",
    "dosya",
    "does",
    "fix",
    "for",
    "from",
    "file",
    "files",
    "find",
    "gibi",
    "ile",
    "icin",
    "identify",
    "implement",
    "hangi",
    "kontrol",
    "locate",
    "make",
    "method",
    "please",
    "modify",
    "nerede",
    "olan",
    "plan",
    "path",
    "tamam",
    "the",
    "uygula",
    "this",
    "that",
    "using",
    "verify",
    "where",
    "which",
    "with",
    "yap",
    "yeni"
]);
const QUERY_WORDS = new Set([
    "an", "are", "at", "be", "by", "do", "et", "in", "is", "it", "of", "on", "or", "to",
    "caller", "callers", "defined", "definition", "function", "fonksiyon", "fonksiyonu", "impact", "etki", "etkileri"
]);
const SCHEMA_QUERY = /^(?:prisma|schema|[şs]ema|model|enum|datasource|generator)/iu;
// Preserve spelling for exact matches, including short names such as go().
// A question containing just one target can name a plain lowercase function.
export function symbolIdentifiers(task) {
    const identifiers = task.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? [];
    // A model may itself be named File, Plan or another common task word.
    if (identifiers.some((name) => SCHEMA_QUERY.test(name)))
        return new Set(identifiers);
    return new Set(identifiers.filter((name) => {
        const lower = name.toLowerCase();
        return name.length >= 2 && !STOP_WORDS.has(lower) && !QUERY_WORDS.has(lower);
    }));
}
function words(text) {
    const separated = text
        .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, "$1 $2")
        .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2");
    const tokens = separated.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
        .replaceAll("ı", "i").match(/[\p{L}\p{N}]+/gu) ?? [];
    return tokens.map((token) => /^authenticat(?:e[ds]?|ion|ing)$/u.test(token) ? "auth" : token);
}
export function taskTerms(task) {
    const terms = new Set();
    for (const term of words(task)) {
        if (term.length < 3 && term !== "ui" && term !== "db")
            continue;
        if (!STOP_WORDS.has(term))
            terms.add(term);
        if (terms.size >= 80)
            break;
    }
    return terms;
}
// Keep original terms for projects whose identifiers are in Turkish.
const aliases = [
    [/^anahtar/u, "key"], [/^dogrula/u, "auth"], [/^yetki/u, "permission"],
    [/^yonetim/u, "admin"], [/^sayfa/u, "page"], [/^formu/u, "form"],
    [/^olustur/u, "create"], [/^ayarlar/u, "settings"], [/^giris/u, "login"],
    [/^kullanici/u, "user"], [/^arama/u, "search"], [/^liste/u, "list"],
    [/^degisiklik/u, "changes"], [/^incele/u, "review"],
    [/^invoices?$/u, "billing"], [/^(?:npm|pnpm|yarn)$/u, "package"]
];
export function searchTerms(task) {
    const terms = taskTerms(task);
    for (const term of [...terms]) {
        const alias = aliases.find(([pattern]) => pattern.test(term));
        if (alias)
            terms.add(alias[1]);
        if (term.endsWith("s") && terms.has(term.slice(0, -1)))
            terms.delete(term);
    }
    if (terms.has("create") && terms.has("component"))
        terms.add("form");
    return terms;
}
export function scoreFile(record, terms, changed, untracked) {
    const edited = changed.has(record.path) || untracked.has(record.path);
    if (terms.size === 0)
        return 0;
    const pathWords = new Set(words(record.path));
    const fileWords = new Set(words(basename(record.path)));
    const symbolWords = new Set(words(record.symbols.map(({ name }) => name).join(" ")));
    const metadata = new Set(words([record.snippet, ...record.routes, ...record.imports].join(" ")));
    let score = 0;
    for (const term of terms) {
        if (pathWords.has(term) || pathWords.has(term + "s"))
            score += 12;
        if (fileWords.has(term) || fileWords.has(term + "s"))
            score += 6;
        if (symbolWords.has(term) || symbolWords.has(term + "s"))
            score += 8;
        if (metadata.has(term))
            score += 3;
    }
    if (/\.prisma$/iu.test(record.path) && terms.has("prisma")
        && [...terms].some((term) => /^(?:schema|sema|model|enum|datasource|generator)/u.test(term)))
        score += 24;
    if (edited && (terms.has("review") || terms.has("diff") || terms.has("changes")))
        score += 20;
    if (score < 6)
        return 0;
    if (edited)
        score += 5;
    if (record.role === "test")
        score += terms.has("test") || terms.has("tests") ? 10 : -8;
    if (record.role === "source")
        score += 2;
    if (record.role === "manifest")
        score += 10;
    if (record.role === "docs" && !terms.has("docs") && !terms.has("documentation"))
        score -= 5;
    if (terms.has(stem(record)))
        score += 9;
    if (terms.has("backend") && (pathWords.has("admin") || pathWords.has("frontend")))
        score -= 12;
    if ((terms.has("frontend") || terms.has("component") || terms.has("ui"))
        && /\.(?:[jt]sx|vue|svelte)$/u.test(record.path))
        score += 6;
    return score;
}
function stem(record) {
    return basename(record.path, extname(record.path)).toLowerCase();
}
// A model such as User can have many similarly named application files.
// Prefer a literal schema declaration when the query asks about the schema.
export function prismaDeclaration(file, identifiers) {
    if (!/\.prisma$/iu.test(file.path))
        return;
    const names = new Set([...identifiers].map((name) => name.toLowerCase()));
    const requested = [...names].some((name) => SCHEMA_QUERY.test(name));
    if (!requested)
        return;
    return file.symbols.find((symbol) => {
        if ((symbol.kind === "datasource" || symbol.kind === "generator") && !names.has(symbol.kind))
            return false;
        return names.has(symbol.name.toLowerCase());
    });
}
function explicitMatches(files, task) {
    const normalized = task.replace(/\\/gu, "/");
    const names = new Set(normalized.match(/[\p{L}\p{N}_$./@-]+/gu)?.map((name) => name.replace(/\.+$/u, "")));
    const paths = files.filter(({ path }) => {
        if (names.has(path) || names.has("./" + path))
            return true;
        if (!path.includes("/"))
            return false;
        const index = normalized.indexOf(path);
        if (index === -1)
            return false;
        const before = normalized[index - 1] ?? "";
        const after = normalized[index + path.length] ?? "";
        return !/[\p{L}\p{N}_-]/u.test(before + after);
    });
    if (paths.length)
        return paths;
    const identifiers = symbolIdentifiers(normalized);
    const schemas = [];
    const matches = [];
    let namedFile = false;
    for (const file of files) {
        if (prismaDeclaration(file, identifiers))
            schemas.push(file);
        if (names.has(basename(file.path))) {
            namedFile = true;
            matches.push(file);
        }
        else if (file.symbols.some(({ name, kind }) => identifiers.has(name)
            && ((identifiers.size === 1 && kind === "function") || /[a-z][A-Z]|[_$]/u.test(name)))) {
            matches.push(file);
        }
    }
    if (!namedFile && schemas.length)
        return schemas;
    return matches.length <= 4 ? matches : [];
}
export function selectRelevantFiles(files, terms, changedFiles, untrackedFiles, maxFiles, task = "") {
    if (task) {
        const matches = explicitMatches(files, task);
        if (matches.length)
            return matches.slice(0, maxFiles);
    }
    const changed = new Set(changedFiles.map((file) => file.replace(/\\/g, "/")));
    const untracked = new Set(untrackedFiles.map((file) => file.replace(/\\/g, "/")));
    const scored = files.map((file) => ({
        file,
        score: scoreFile(file, terms, changed, untracked)
    }));
    const ranked = scored.sort((a, b) => {
        const scoreDelta = b.score - a.score;
        return scoreDelta || a.file.path.localeCompare(b.file.path);
    });
    const bestScore = ranked[0]?.score ?? 0;
    // A common word in an otherwise unrelated prompt is a poor navigation hint.
    if (terms.size >= 3 && bestScore < 24 && ranked[4]?.score >= 8)
        return [];
    const threshold = Math.max(8, Math.ceil(bestScore * 0.88));
    const selected = [];
    const uncovered = new Set(terms);
    for (const { file, score } of ranked) {
        if (score < threshold / 2 || selected.length >= maxFiles)
            break;
        if (score < threshold && !uncovered.has(stem(file)))
            continue;
        selected.push(file);
        for (const word of words(file.path))
            uncovered.delete(word);
    }
    return selected;
}
//# sourceMappingURL=rank.js.map