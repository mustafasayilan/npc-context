# Changelog

## Unreleased

- Aligned the English, Turkish and Russian guides and added automated checks for documentation drift.
- Added a local archive installation path for npm policies that block remote tarballs, plus `npc-context --version`.
- Scoped change previews to the requested subdirectory and preserved Unicode paths in manual context. Project setup and diagnostics now agree on the repository root.
- Improved exact function lookup and file-level impact hints. Protected local settings and generated reports from writes through directory links.
- Restored local Git excludes for Codex hooks installed before Git initialization. Protection now refreshes stale NPC pre-commit paths while preserving customized scripts.
- Added automatic Codex and Claude Code previews with opt-in session and prompt hooks. Existing agent settings are merged by event.
- Added incremental project indexes with automatic cleanup after 30 idle days. The cache is limited to 16 MiB per project and 64 MiB overall.
- Added compact previews, changed block detection, direct call and import hints, and line ranges for JavaScript, TypeScript, Python and Prisma.
- Improved Turkish lookups and discovery of source modules named `cache`, `logs` and `storage`.
- Added local Git protection, a staged-file check and index diagnostics.
- Moved Claude Code project instructions to `CLAUDE.local.md`. Claude-only context generation skips the legacy Codex copy. The explicit `buildIndex()` API still exports the JSON index.
- Added TypeScript as a runtime dependency for syntax analysis.

## 0.1.0

Initial public-ready implementation.

- Node.js/TypeScript CLI
- Codex and Claude Code adapters
- project and global instruction installation
- local context generation
- git branch, remote, status, diff, and untracked-file awareness
- route, symbol, import, manifest, and task-term ranking
- token-estimation benchmark command
- Windows and Linux CI template
- Apache-2.0 license, NOTICE, trademark policy, contribution guide, security notes, and disclaimer
