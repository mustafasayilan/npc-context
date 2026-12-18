import type { GitInfo } from "./types.js";
export declare function getGitRoot(root: string): Promise<string>;
export declare function changedRanges(root: string, path: string): Promise<{
    start: number;
    end: number;
    deletion: boolean;
}[]>;
export declare function getWorkingTreeChanges(root: string): Promise<Pick<GitInfo, "changedFiles" | "untrackedFiles">>;
export declare function getGitInfo(root: string): Promise<GitInfo>;
