export declare function installGlobalExcludes(): Promise<string>;
export declare function assertLocalFiles(root: string, paths: string[]): Promise<void>;
export declare function installProjectExcludes(root: string, additional?: string[]): Promise<boolean>;
export declare function protectProject(root: string, cli: string): Promise<string>;
export declare function stagedNpcFiles(root: string): Promise<string[]>;
