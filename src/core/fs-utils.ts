import { lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join, relative } from "node:path";
import { MAX_FILE_BYTES } from "./constants.js";
import { normalizePath } from "./platform.js";

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export async function readText(path: string): Promise<string> {
  return readFile(path, "utf8");
}

export async function readTextIfExists(path: string): Promise<string> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > MAX_FILE_BYTES) return "";
    return await readText(path);
  } catch {
    return "";
  }
}

export async function writeText(path: string, value: string): Promise<void> {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (!(await lstat(directory)).isDirectory()) throw new Error("Expected a regular directory at " + directory);
  const info = await lstat(path).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (info && !info.isFile()) throw new Error("Expected a regular file at " + path);
  // Replace the output atomically, leaving other hard links to the old file intact.
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, value, { mode: 0o600, flag: "wx" });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

export function sha1(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 12);
}

export function relativePosix(root: string, path: string): string {
  return normalizePath(relative(root, path));
}

export async function walkFiles(root: string, skipDir: (relativePath: string) => boolean): Promise<string[]> {
  const files: string[] = [];
  async function visit(current: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        if (!skipDir(relativePosix(root, fullPath))) {
          await visit(fullPath);
        }
      } else if (entry.isFile()) {
        files.push(relativePosix(root, fullPath));
      }
    }
  }
  await visit(root);
  return files;
}

export function utcNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}
