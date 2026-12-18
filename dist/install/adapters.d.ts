import type { Agent, AgentSelection, InstallScope } from "../core/types.js";
export declare function instructionFile(root: string, scope: InstallScope, agent: Agent): Promise<string>;
export interface InstallResult {
    files: string[];
    /** @deprecated The tracked .gitignore is no longer updated. */
    gitignoreUpdated: boolean;
    localExcludeUpdated: boolean;
}
export declare function installInstructions(root: string, scope: InstallScope, agentSelection: AgentSelection, options?: {
    hooks?: boolean;
    cliPath?: string;
}): Promise<InstallResult>;
