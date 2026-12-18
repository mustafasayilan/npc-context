import type { ImportReference, LocalCall, SymbolHint } from "./types.js";
export declare function scriptDetails(relativePath: string, text: string): {
    symbols: SymbolHint[];
    imports: string[];
    references: ImportReference[];
    localCalls: LocalCall[];
};
