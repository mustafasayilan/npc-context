import type { FileSummary } from "./types.js";
export interface IndexStats {
    reused: number;
    analyzed: number;
    removed: number;
    cache: "hit" | "updated" | "skipped";
    partial?: boolean;
    persisted?: number;
}
export declare function cacheStatus(prune?: boolean): Promise<{
    directory: string;
    projects: number;
    bytes: number;
    removed: number;
    maxSnapshotBytes: number;
    maxTotalBytes: number;
    maxAgeDays: number;
}>;
export declare function indexFiles(root: string, task: string, useCache?: boolean, budgetMs?: number): Promise<{
    files: FileSummary[];
    stats: IndexStats;
}>;
