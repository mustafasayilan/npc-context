# Contributing

Thanks for considering a contribution to VamaoLabs NPC Context.

## Development

```bash
npm ci
npm run check
```

The CLI loads TypeScript for JavaScript and TypeScript analysis. Keep runtime dependencies small and review any additions for global installation.

## Design Rules

- Keep scanning local and deterministic.
- Do not send source code to external services.
- Do not modify application behavior during context generation.
- Keep generated context compact.
- Prefer cross-platform Node APIs over shell-specific behavior.
- Avoid symlinks for agent setup because they are fragile on Windows.

## Pull Requests

Build and test before opening a pull request. Include the matching changes in `dist/` so the GitHub archive contains a working CLI.

```bash
npm run check
npm run benchmark:sample
npm run benchmark:realistic
```

By submitting a contribution, you agree that it is licensed under Apache-2.0 unless explicitly stated otherwise.

## Branding

Do not use VamaoLabs names, logos, or product names to imply that a fork or modified build is an official release. See [TRADEMARKS.md](TRADEMARKS.md).
