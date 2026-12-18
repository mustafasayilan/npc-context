export declare function isDependencyTask(task: string): boolean;
export declare function isCandidate(relativePath: string, dependencyTask: boolean): boolean;
export declare function discoverFiles(root: string, task: string): Promise<string[]>;
