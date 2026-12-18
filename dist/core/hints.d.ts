import type { FileSummary, GitInfo } from "./types.js";
export declare function quote(value: string): string;
export declare function reviewPriority(path: string): number;
export declare function changesOnly(task: string): boolean;
interface HintRow {
    file: FileSummary;
    prefix: string;
    suffix: string;
    local?: string;
}
export declare function projectHints(root: string, files: FileSummary[], task: string, git: Pick<GitInfo, "changedFiles" | "untrackedFiles">, maxFiles: number, forceImpact?: boolean): Promise<HintRow[]>;
export {};
