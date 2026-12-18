# VamaoLabs NPC Context

NPC Context gives Codex and Claude Code a compact map of the files and functions relevant to a task. It searches the working tree locally, reuses an index between sessions and returns the most useful locations first.

[Turkish guide](docs/tr.md) · [Russian guide](docs/ru.md) · [Architecture](docs/architecture.md) · [Benchmarks](docs/benchmarks.md)

## What’s new

- **Automatic previews for Claude Code and Codex.** Optional hooks prepare a map at session start and when you submit a task.
- **Incremental indexing.** Each project has one compressed index. Unchanged files reuse their summaries. New and changed sources are analyzed on demand.
- **Function ranges and impact analysis.** See the lines that define a function, its direct calls and imports, and where other code uses it.
- **Change review.** Git changes are mapped to the affected methods and top-level lines. Source files take priority over documentation.
- **Better discovery.** Code under paths like `src/cache` and `app/logs` is searchable. Prisma models, enums, views and other declarations have named ranges. Turkish and English queries are supported.
- **Bounded storage.** Cleanup runs automatically. The default limits are 30 idle days, 16 MiB per project and 64 MiB overall.

See the [changelog](CHANGELOG.md) for migration notes.

## Try a lookup

Download the [GitHub ZIP](https://github.com/mustafasayilan/npc-context/archive/refs/heads/main.zip), extract it and open the directory containing `package.json`. Use Node.js 18.18 or newer and npm to install a standalone copy.

```bash
npm install --global --install-links .
npc-context help
```

If npm permits remote archives you can also install directly. If you get `EALLOWREMOTE`, use the extracted directory above and keep your npm policy unchanged.

```bash
npm install -g https://github.com/mustafasayilan/npc-context/archive/refs/heads/main.tar.gz
```

In a project, replace `saveItem` with one of your own function names.

```bash
npc-context preview --compact "where is saveItem"
npc-context preview --compact --impact --stats "saveItem"
```

An impact query might return this map.

```text
NPC Context
"src/service.ts":3-6 saveItem *
imports "src/db.ts":1-3 updateItem
used-by "src/form.ts":2-4 onSave
```

Start with lines 3 through 6 of `service.ts`. The asterisk marks a local change. `imports` points to a dependency and `used-by` points to a caller or usage site. Inline `calls` and `used-by` refer to the same file.

The default preview fits **four paths and 320 UTF-8 bytes**, including the header. A header alone means no suitable hints fit the request. A partial map means the scan reached its time budget. Verify the relevant lines before making changes.

## Set up an agent

Choose **one scope per agent**. Installing both project and global rules can load the same instructions twice. Run the installer from a stable installation because the hooks reference the installed Node.js and NPC Context paths.

| Goal | Command |
| --- | --- |
| Claude Code in all local projects | `npc-context install --global --agent claude --hooks` |
| Codex in all local projects | `npc-context install --global --agent codex --hooks` |
| Both agents in all local projects | `npc-context install --global --agent both --hooks` |
| Claude Code in the current project | `npc-context init --project --agent claude --hooks` |
| Codex in the current project | `npc-context init --project --agent codex --hooks` |

Project setup and diagnostics use the Git root even when started in a subdirectory. Omit `--hooks` to install only instructions and Git excludes. Repeating the same setup updates the NPC block and the matching hooks while preserving unrelated settings. Omission of `--hooks` leaves any existing hooks in place.

Open a new session and inspect `/hooks`. **Codex requires review and trust for new or changed local hook definitions.** Project hooks also require a trusted project. See [Codex hooks](https://developers.openai.com/codex/hooks/) and the [Claude Code hooks reference](https://code.claude.com/docs/en/hooks). The command hooks use POSIX shell quoting and have been tested on Linux. See [requirements](docs/minimum-requirements.md) for other environments.

### Claude Code

| Scope | Instructions | Optional hook settings |
| --- | --- | --- |
| User | `~/.claude/CLAUDE.md` | `~/.claude/settings.json` |
| Project | `CLAUDE.local.md` | `.claude/settings.local.json` |

`CLAUDE_CONFIG_DIR` overrides the user directory. Project installation leaves the team’s `CLAUDE.md` and `.claude/settings.json` untouched. If you previously used `.npc-context/CLAUDE.md`, run the installer again in your preferred scope. See [Claude Code memory](https://code.claude.com/docs/en/memory) and [settings](https://code.claude.com/docs/en/settings).

### Codex

| Scope | Instructions | Optional hook settings |
| --- | --- | --- |
| User | `~/.codex/AGENTS.md` or an existing nonempty `AGENTS.override.md` | `~/.codex/hooks.json` |
| Project | `.npc-context/AGENTS.md` | `.codex/hooks.json` |

`CODEX_HOME` overrides the user directory. The project instruction file is a local reference. Use the hooks or a global instruction block for automatic operation. The installer refuses to write personal settings into tracked project files.

### How the hooks work

- `SessionStart` checks local Git protection and returns up to three changed paths.
- `UserPromptSubmit` passes the task through standard input and returns a compact preview. The hook gives new-file analysis a five-second soft limit. Later queries can resume an incomplete scan.
- A failed scan reports a warning so the agent can continue with focused reads.

If you move Node.js or reinstall NPC Context at a different location, repeat the setup and review the hooks again. To disable automation, remove only the NPC Context command entries for these two events from the relevant settings file. Remove the marked NPC block from the instruction file if you also want to remove its instructions.

## Commands

```bash
npc-context preview --root . "review"
npc-context preview --root . "Prisma User model"
npc-context preview --max-files 2 --max-bytes 160 "login validation"
npc-context preview --no-cache "saveItem"
npc-context cache status --json
npc-context cache prune
npc-context --version
npc-context doctor --root .
npc-context protect --root .
npc-context git-check --root .
```

`--stats` writes analysis and reuse counts to standard error, keeping them out of the agent map. `doctor` reports instructions and hook registrations separately for each scope. Unused integrations can show warnings.

## Storage and privacy

The first task scan creates an index under `$XDG_CACHE_HOME/npc-context` or `~/.cache/npc-context`. It contains relative file paths, fingerprints, symbols, routes, imports and reference locations. Source snippets and prompt history are excluded. Subsequent scans check paths and metadata to detect changes, deletions and moves.

Expired indexes are removed on the next startup, scan or manual prune. If the total exceeds the budget, the oldest indexes are evicted first. Oversized projects retain a subset of their summaries and rescan the remaining files when needed. Files larger than 350,000 bytes are skipped. Static analysis can miss dynamic calls or aliases. See [language coverage](docs/architecture.md).

NPC Context makes no model API calls. When you enable agent integration the map can appear in the agent’s model requests and transcript. Treat paths and symbol names as untrusted data. See [security notes](SECURITY.md).

### Local files and Git

Automatic previews use the user cache. For an explicit Markdown report, run one of these commands.

```bash
npc-context context "add a settings page" --agent claude
npc-context context "add a settings page" --no-legacy
```

`context` writes `.npc-context/task-context.md`. It also writes `.codex-npc/task-context.md` for compatibility unless you select Claude Code or pass `--no-legacy`. The explicit `buildIndex()` API exports `.npc-context/index.json`. Manual benchmarks write local reports including the benchmark prompt.

Keep generated instructions, settings, indexes and reports out of commits. `protect` adds local excludes and installs a pre-commit check where possible. Existing hooks and custom hook paths are preserved. Add `npc-context git-check` to your existing checks in those cases. Git excludes do not protect tracked files or manual browser uploads.

## Development and benchmarks

```bash
npm ci
npm run check
npm run benchmark:sample
npm run benchmark:realistic
```

The sample fixture produces a map of about 22 estimated tokens for 13 candidate files. The synthetic suite produces maps of 31–64 estimated tokens for 68 candidate files. These figures measure the map. Total usage also includes agent instructions, later reads, tool calls and responses. See [benchmark methodology](docs/benchmarks.md) and [release instructions](docs/release.md).

The repository includes the compiled CLI under `dist/` for GitHub archive installs. Keep those files in sync with `src/`. Dependency directories and personal agent settings stay local.

## Support and license

[Sponsor Mustafa on GitHub](https://github.com/sponsors/mustafasayilan) · [Funding setup](docs/funding.md) · [Contributing](CONTRIBUTING.md) · [Support](SUPPORT.md)

The Sponsor button in `.github/FUNDING.yml` links to the maintainer’s account. The software comes without a warranty. Review generated files and any edits made by your agent.

Source code is licensed under [Apache-2.0](LICENSE). See [NOTICE](NOTICE), [trademarks](TRADEMARKS.md) and [disclaimer](DISCLAIMER.md). This independent project is unaffiliated with OpenAI and Anthropic.
