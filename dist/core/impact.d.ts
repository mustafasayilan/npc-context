import type { FileSummary, SymbolHint } from "./types.js";
export interface ImpactHint {
    path: string;
    relation: "imports" | "used-by";
    symbol?: SymbolHint;
    line?: number;
}
export declare function localImpact(file: FileSummary, selected: SymbolHint): {
    calls: SymbolHint | undefined;
    usedBy: SymbolHint | undefined;
};
export declare function impactHints(files: FileSummary[], selected: FileSummary[], terms: Set<string>, focus?: Map<string, SymbolHint>): ImpactHint[];
