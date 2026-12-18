import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join, relative } from "node:path";
import { normalizePath } from "./platform.js";
export async function pathExists(path) {
    try {
        await stat(path);
        return true;
    }
    catch {
        return false;
    }
}
export async function readText(path) {
    return readFile(path, "utf8");
}
export async function readTextIfExists(path) {
    try {
        return await readText(path);
    }
    catch {
        return "";
    }
}
export async function writeText(path, value) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, value, "utf8");
}
export function sha1(value) {
    return createHash("sha1").update(value).digest("hex").slice(0, 12);
}
export function relativePosix(root, path) {
    return normalizePath(relative(root, path));
}
export async function walkFiles(root, skipDir) {
    const files = [];
    async function visit(current) {
        let entries;
        try {
            entries = await readdir(current, { withFileTypes: true });
        }
        catch {
            return;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
            const fullPath = join(current, entry.name);
            if (entry.isDirectory()) {
                if (!skipDir(relativePosix(root, fullPath))) {
                    await visit(fullPath);
                }
            }
            else if (entry.isFile()) {
                files.push(relativePosix(root, fullPath));
            }
        }
    }
    await visit(root);
    return files;
}
export function utcNow() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}
//# sourceMappingURL=fs-utils.js.map