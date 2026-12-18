import { type IndexStats } from "../core/cache.js";
export declare function findProjectRoot(cwd: string): Promise<string | undefined>;
interface PreviewOptions {
    cwd?: string;
    maxFiles?: number;
    maxBytes?: number;
    useCache?: boolean;
    onIndex?: (stats: IndexStats) => void;
    impact?: boolean;
    indexMs?: number;
}
export declare function renderPreview(root: string, task: string, options?: PreviewOptions): Promise<string>;
export {};
