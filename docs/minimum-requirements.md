# Minimum requirements

## Command line

- Node.js 18.18 or newer and npm for the installation examples in the [README](../README.md).
- Read access to the project. The `preview` command works without configuring an agent. Use `--no-cache` to skip the shared index.
- Write access to the relevant directories for project output, local Git protection or user-level agent settings.

If npm reports `EALLOWREMOTE`, its [remote archive policy](https://docs.npmjs.com/cli/v11/using-npm/config/#allow-remote) restricts URL installs. Download the repository ZIP, extract it, open the directory that contains `package.json`, and run `npm install --global --install-links .`. The [install-links option](https://docs.npmjs.com/cli/v11/commands/npm-install/#install-links) installs a copy with its dependencies.

Git enables change detection and commit checks. For faster discovery, install ripgrep (`rg`). If ripgrep is unavailable, NPC Context tries Git and then a directory walk. The directory walk cannot interpret all repository ignore rules.

Local indexing runs without a GPU, Python, model API credentials or an internet connection. Installing dependencies and running an AI agent have separate requirements.

## Automatic agent integration

Install the CLI in a stable location before using `--hooks`. The agent needs access to Node.js, the installed CLI and the project. Use a version of Codex or Claude Code that supports `SessionStart` and `UserPromptSubmit` command hooks.

The hook commands require a POSIX-compatible shell and have been tested on Linux. Choose one scope per agent, either global or project-local, to avoid duplicate calls. Review the configuration in a new session with `/hooks`. If hooks are unavailable, use `npc-context preview` in the project directory.

## Resource use

A first scan reads eligible files and loads TypeScript on demand for JavaScript and TypeScript analysis. Later scans still check file paths and metadata. Memory and runtime vary with the number and complexity of the files. The scanner skips files larger than 350,000 bytes.

The index lives under `$XDG_CACHE_HOME/npc-context` when the variable names an absolute directory, otherwise under `~/.cache/npc-context`. The compressed limit is 16 MiB per project and 64 MiB in total. A project that exceeds the limit may need to reanalyze some files on later scans. Cleanup removes indexes after 30 idle days. Check actual usage with `npc-context cache status`.

Manual `context` and `benchmark` commands write separate files inside the project. Their output is outside the shared index budget. See the [architecture notes](architecture.md) for index cleanup and language coverage.
