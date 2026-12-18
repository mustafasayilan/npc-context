import type { Agent, InstallScope } from "../core/types.js";
export interface Update {
    file: string;
    previous: string;
    content: string;
}
export declare function configDir(root: string, scope: InstallScope, agent: Agent): string;
export declare function readOptional(file: string): Promise<string>;
export declare function writeUpdate({ file, previous, content }: Update): Promise<void>;
export declare function settingsFile(root: string, scope: InstallScope, agent: Agent): string;
export declare function hasHooks(settings: unknown): boolean;
export declare function hookUpdate(root: string, scope: InstallScope, agent: Agent, cliPath?: string): Promise<Update>;
