import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { MAX_FILE_BYTES, VERSION } from "./constants.js";
import { discoverFiles } from "./discover.js";
import { summarizeFile } from "./summarize.js";
const MiB = 1024 * 1024;
const maxSnapshotBytes = 16 * MiB;
const maxDecodedBytes = 96 * MiB;
const maxAge = 30 * 24 * 3600_000;
const maxTotalBytes = 64 * MiB;
const snapshotName = /^[a-f0-9]{64}\.json\.gz$/;
const temporaryName = /^[a-f0-9]{64}\.json\.gz\.[a-f0-9-]{36}\.tmp$/;
function cacheDirectory() {
    const base = process.env.XDG_CACHE_HOME;
    return join(base && isAbsolute(base) ? base : join(homedir(), ".cache"), "npc-context");
}
async function directoryEntries() {
    const directory = cacheDirectory();
    const files = await readdir(directory, { withFileTypes: true }).catch((error) => {
        if (error.code === "ENOENT")
            return [];
        throw error;
    });
    return Promise.all(files.filter((item) => item.isFile()
        && (snapshotName.test(item.name) || temporaryName.test(item.name))).map(async ({ name }) => {
        const path = join(directory, name);
        const info = await lstat(path).catch(() => undefined);
        if (!info?.isFile())
            return;
        return { path, size: info.size, lastUse: info.mtimeMs, temporary: temporaryName.test(name) };
    }));
}
// Only remove files owned by the indexer. A concurrent writer may still be using its temp file.
export async function cacheStatus(prune = false) {
    const now = Date.now();
    const entries = (await directoryEntries()).filter((entry) => entry !== undefined);
    entries.sort((a, b) => b.lastUse - a.lastUse || a.path.localeCompare(b.path));
    let bytes = 0;
    let projects = 0;
    let removed = 0;
    for (const entry of entries) {
        const expired = now - entry.lastUse >= (entry.temporary ? 3600_000 : maxAge);
        const exceedsLimit = !entry.temporary && (entry.size > maxSnapshotBytes || bytes + entry.size > maxTotalBytes);
        if (prune && (expired || exceedsLimit)) {
            try {
                await unlink(entry.path);
                removed++;
                continue;
            }
            catch (error) {
                if (error.code === "ENOENT")
                    continue;
                throw error;
            }
        }
        if (!entry.temporary) {
            bytes += entry.size;
            projects++;
        }
    }
    return { directory: cacheDirectory(), projects, bytes, removed, maxSnapshotBytes, maxTotalBytes, maxAgeDays: maxAge / 86400_000 };
}
function validFile(file) {
    const strings = (items) => Array.isArray(items) && items.every((item) => typeof item === "string");
    const validLocation = (item) => typeof item.name === "string" && Number.isSafeInteger(item.line) && item.line > 0;
    return typeof file.path === "string" && strings(file.imports) && strings(file.routes)
        && Array.isArray(file.symbols) && file.symbols.every((symbol) => validLocation(symbol)
        && (symbol.endLine === undefined || (Number.isSafeInteger(symbol.endLine) && symbol.endLine >= symbol.line)))
        && (file.references === undefined || (Array.isArray(file.references)
            && file.references.every((ref) => typeof ref.source === "string" && validLocation(ref))))
        && (file.localCalls === undefined || (Array.isArray(file.localCalls)
            && file.localCalls.every((call) => Number.isSafeInteger(call.targetLine) && validLocation(call))));
}
async function readSnapshot(path) {
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
        const info = await handle.stat();
        if (!info.isFile() || info.size > maxSnapshotBytes || Date.now() - info.mtimeMs >= maxAge)
            return new Map();
        const bytes = gunzipSync(await handle.readFile(), { maxOutputLength: maxDecodedBytes });
        const snapshot = JSON.parse(bytes.toString("utf8"));
        if (snapshot.version !== VERSION || !Array.isArray(snapshot.entries))
            return new Map();
        const cached = new Map();
        for (const entry of snapshot.entries) {
            const file = entry.file;
            if (typeof entry.fingerprint !== "string" || !validFile(file))
                return new Map();
            cached.set(file.path, entry);
        }
        const now = new Date();
        await handle.utimes(now, now).catch(() => undefined);
        return cached;
    }
    finally {
        await handle.close();
    }
}
async function writeSnapshot(path, entries) {
    // Large workspaces can exceed the disk budget. Retain a bounded prefix and
    // return all analyzed records to the caller regardless of persistence.
    const chunks = [];
    let length = 64;
    let count = 0;
    for (const entry of entries) {
        const chunk = JSON.stringify(entry);
        length += Buffer.byteLength(chunk) + 1;
        if (length > maxDecodedBytes)
            break;
        chunks.push(chunk);
        count++;
    }
    let compressed;
    while (count) {
        const data = '{"version":' + VERSION + ',"entries":[' + chunks.join(",") + ']}';
        compressed = gzipSync(data, { level: 1 });
        if (compressed.length <= maxSnapshotBytes)
            break;
        count = Math.floor(count * 0.95 * maxSnapshotBytes / compressed.length);
        chunks.length = count;
    }
    if (!count || !compressed) {
        await unlink(path).catch(() => undefined);
        return 0;
    }
    await mkdir(cacheDirectory(), { recursive: true, mode: 0o700 });
    const temporary = path + "." + randomUUID() + ".tmp";
    try {
        await writeFile(temporary, compressed, { flag: "wx", mode: 0o600 });
        await rename(temporary, path);
        return count;
    }
    finally {
        await unlink(temporary).catch(() => undefined);
    }
}
async function fingerprint(root, path) {
    const info = await lstat(join(root, path), { bigint: true }).catch(() => undefined);
    if (!info?.isFile() || info.size > MAX_FILE_BYTES)
        return;
    return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(":");
}
export async function indexFiles(root, task, useCache = true, budgetMs = Infinity) {
    const deadline = Date.now() + budgetMs;
    const directory = await realpath(root);
    const key = createHash("sha256").update(directory).digest("hex");
    const path = join(cacheDirectory(), key + ".json.gz");
    const [files, cached] = await Promise.all([
        discoverFiles(directory, task),
        useCache ? readSnapshot(path).catch(() => new Map()) : new Map()
    ]);
    const stats = { reused: 0, analyzed: 0, removed: 0, cache: "skipped" };
    const originalSize = cached.size;
    const entries = [];
    async function lookup(relative, defer) {
        const stamp = await fingerprint(directory, relative);
        if (!stamp)
            return;
        const previous = cached.get(relative);
        cached.delete(relative);
        if (previous?.fingerprint === stamp) {
            stats.reused++;
            return previous;
        }
        if (defer) {
            stats.partial = true;
            return;
        }
        stats.analyzed++;
        const summary = await summarizeFile(directory, relative);
        if (!summary)
            return;
        // Neither prompts nor source snippets are part of the reusable project index.
        summary.snippet = "";
        return { fingerprint: stamp, file: summary };
    }
    const batchSize = 32;
    for (let offset = 0; offset < files.length; offset += batchSize) {
        // Always process at least one batch of misses. Keep validating previously
        // indexed files even after the hook's soft time limit has elapsed.
        const defer = stats.analyzed > 0 && Date.now() >= deadline;
        const batch = await Promise.all(files.slice(offset, offset + batchSize).map((path) => lookup(path, defer)));
        entries.push(...batch.filter((entry) => entry !== undefined));
    }
    stats.removed = cached.size;
    if (useCache) {
        if (stats.reused && stats.reused === originalSize && entries.length === originalSize) {
            stats.cache = "hit";
        }
        else {
            const persisted = await writeSnapshot(path, entries).catch(() => 0);
            if (persisted)
                stats.cache = "updated";
            if (persisted < entries.length)
                stats.persisted = persisted;
        }
        await cacheStatus(true).catch(() => undefined);
    }
    return { files: entries.map((entry) => entry.file), stats };
}
//# sourceMappingURL=cache.js.map