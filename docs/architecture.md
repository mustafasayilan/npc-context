# Architecture

NPC Context is a Node.js CLI with a small deterministic core.

```text
CLI
  commands: init, install, context, preview, cache, benchmark, doctor, protect, git-check

Core
  discovery: rg first, then Git-aware and recursive fallbacks
  summarizer: declarations, line ranges, routes, imports, direct calls
  git: branch, remote, status, changed files, recent branches
  ranking: task terms + git diff + symbols + routes + manifests
  context writer: .npc-context/task-context.md
  benchmark: broad candidate estimate vs generated context estimate

Adapters
  Codex: user instructions and optional local hooks
  Claude Code: local or user instructions and optional hooks
  Project instructions: .npc-context/AGENTS.md and CLAUDE.local.md
```

## Context Flow

1. The agent or user runs `npc-context context "<task>" --root .`.
2. NPC Context excludes helper output with Git's local `info/exclude`.
3. It discovers candidate files while skipping heavy folders.
4. It reuses unchanged summaries and analyzes new or changed files.
5. It reads git state and branch information.
6. It ranks summaries for the task.
7. It writes `.npc-context/task-context.md`.
8. The agent reads that file before broad repository exploration.

`preview` reads Git status at startup. For a task it performs discovery and reads the working tree status in parallel. Explicit paths and named symbols take priority. The default output is limited to four paths and 320 UTF-8 bytes. The renderer drops a symbol before dropping its path. Ambiguous prompts can return just the header.

Codex and Claude Code share a command hook. `SessionStart` checks Git protection and obtains changed paths. `UserPromptSubmit` forwards up to 8,192 characters through stdin. The map is returned as `hookSpecificOutput.additionalContext`. A failed preview returns a warning and allows the agent to continue. These hooks leave project context files untouched. The agent can include the map in its own transcript and model requests.

An explicit subdirectory passed to `preview --root` limits change hints to that directory. Project installation and `doctor` use the Git root for agent settings. The automated preview locates the enclosing project with `--project-only`.

Global Git excludes cover newly created repositories. Local `protect` setup adds repository excludes and a commit check where Git's stock hooks directory is available. The check inspects staged paths and NPC instruction blocks. If the installed CLI moves, the next protection run refreshes an unchanged NPC pre-commit script. Custom scripts and hook paths are preserved.

## Index lifecycle

The project key is a SHA-256 hash of the canonical root directory. File fingerprints include device, inode, size, modification time and change time with nanosecond precision. Discovery still runs on every task scan to account for moves, deletions and ignore rules. The cache contains file metadata and navigation hints. Neither source snippets nor task text are stored in it.

Writers replace one gzip snapshot atomically after changes. Warm reads refresh the last-use time. Missing, stale, unreadable or corrupt snapshots trigger a fresh scan. Startup and indexing clean up snapshots unused for 30 days, temporary writes older than an hour, and excess snapshots beyond 64 MiB in total. Each snapshot is bounded to 16 MiB compressed and 96 MiB decoded. If a project exceeds those limits, later scans reanalyze the uncached tail. Cleanup also runs on demand via `npc-context cache prune`.

The hook sets `--index-ms 5000` so long first scans can save progress before the command timeout. The limit is checked between batches. Partial maps are marked, and only validated summaries are used. A direct preview has no default analysis deadline. The CLI flag `--stats` keeps index counters on stderr and out of model context.

## Code navigation

Project discovery checks directory names in context. A source directory such as `src`, `app`, `lib` or `internal` can contain code under `cache`, `logs` or `storage`. These subtrees exclude data files such as JSON, XML and YAML. Runtime directories outside recognized source trees remain excluded, as do build outputs, `.cache`, `node_modules` and generated code. Startup, task previews and manual context generation use the same candidate filter.

Prisma schema files support up to 512 named blocks per file under the existing 350,000-byte file limit. The parser handles models, enums, views, composite types, generators and data sources. It skips comments and quoted text. A query such as `Prisma User model` prioritizes the matching schema declaration. Only names, kinds and line ranges enter the symbol index.

JavaScript and TypeScript use the TypeScript parser for function, method, arrow and class ranges. Local bindings and import references identify direct calls and usage sites. The index limits each script to 128 declarations, 128 import references and 128 local calls. Malformed files can return start lines only. Python uses indentation and relative import hints. Other recognized languages use best-effort declaration starts. Runtime dispatch, transitive calls and arbitrary path aliases are outside the static map.

For tracked changes, zero-context Git diffs against HEAD identify up to two intersecting declarations per selected file. The map favors inner methods over enclosing classes. `calls` and inline `used-by` point to same-file code. `imports` and `used-by` before a path point to a direct dependency and a reverse reference. A top-level use may only have a line number. Explicit lookups omit related code unless impact is requested.

## Compatibility

The primary output folder is `.npc-context/`.

For compatibility with older Codex workflows, the context command also writes `.codex-npc/task-context.md` unless `--no-legacy` or `--agent claude` is passed.
