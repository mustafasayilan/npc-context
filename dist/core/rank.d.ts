import type { FileSummary, SymbolHint } from "./types.js";
export declare function symbolIdentifiers(task: string): Set<string>;
export declare function taskTerms(task: string): Set<string>;
export declare function searchTerms(task: string): Set<string>;
export declare function scoreFile(record: FileSummary, terms: Set<string>, changed: Set<string>, untracked: Set<string>): number;
export declare function prismaDeclaration(file: FileSummary, identifiers: Set<string>): SymbolHint | undefined;
export declare function selectRelevantFiles(files: FileSummary[], terms: Set<string>, changedFiles: string[], untrackedFiles: string[], maxFiles: number, task?: string): FileSummary[];
