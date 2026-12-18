# Benchmarks

NPC Context includes a local benchmark command. I use it as a sanity check while changing the scanner, not as a promise about anyone's API bill:

```bash
npc-context benchmark --prompt "add a simple settings panel" --root .
```

The benchmark compares:

- **Baseline estimated tokens:** all candidate text/source files that a broad first pass might inspect.
- **NPC Context estimated tokens:** the generated `.npc-context/task-context.md`.

It writes:

```text
.npc-context/benchmark-results.json
.npc-context/benchmark-results.md
```

## Small Fixture

After building:

```bash
npm run benchmark:sample
```

Current result on the included fixture:

```text
Prompt: add a simple settings panel
Candidate files: 13
Selected files: 1
Baseline estimated tokens: 1,627
NPC Context estimated tokens: 22
Estimated savings: 98.6%
```

The fixture is intentionally small so it can run quickly in CI and local smoke tests. Real repositories can show larger or smaller reductions depending on task specificity, repository layout, and how much unrelated source exists.

## Realistic Synthetic Suite

Run:

```bash
npm run benchmark:realistic
```

Current result:

```text
Repository shape: 16 domains, 68 candidate files, 5 prompts
Average estimated savings: 99.4%
```

Per-prompt results:

| Prompt | Candidate files | Selected files | Baseline tokens | NPC tokens | Estimated savings |
| --- | ---: | ---: | ---: | ---: | ---: |
| add a simple settings panel | 68 | 3 | 8,141 | 52 | 99.4% |
| fix invoice total rounding bug | 68 | 3 | 8,141 | 50 | 99.4% |
| add search result ranking by tag | 68 | 1 | 8,141 | 31 | 99.6% |
| update webhook retry handling | 68 | 1 | 8,141 | 33 | 99.6% |
| add permission audit export | 68 | 4 | 8,141 | 64 | 99.2% |

The suite checks for each expected feature directory. The benchmark credits zero savings to an empty result. These percentages compare a full scan to a map, excluding any follow-up work by the agent.

This suite is generated locally by `scripts/benchmark-realistic.mjs`. It models a multi-domain TypeScript SaaS repository with feature services, API route files, tests, and docs. It is still synthetic, but it gives the ranker more noise to work against than the small fixture.

## Important Limits

These numbers are estimates. They compare broad local scan size with NPC Context output size. They are not provider billing guarantees.

Actual token use depends on:

- the agent
- the model
- the chat history
- system and developer instructions
- tool outputs
- files the agent reads after the NPC context
- user follow-up prompts
