# Updating NPC Context on GitHub

Use a short-lived branch based on the current `main`. Review the combined source, tests, documentation and compiled CLI in one pull request before merging. Publishing to npm is a separate action.

## Browser uploads

1. Create a branch from `main` using GitHub’s branch selector.
2. At the repository root, open **Add file → Upload files**. Drag the changed files and directories into the page with their relative paths intact. GitHub accepts [up to 100 files per upload](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository). Upload larger changes in batches on the same branch.
3. Confirm that paths start with `src/`, `dist/` or another repository path. Do not upload a wrapping folder, ZIP archive, dependency directory, local instruction file, hook configuration or cache. Browser uploads bypass local Git hooks.
4. Uploading replacements leaves old files in place. [Delete obsolete files](https://docs.github.com/en/repositories/working-with-files/managing-files/deleting-files-in-a-repository) only when the proposed change explicitly removes them. Preserve team instructions and repository settings.
5. Open a pull request into `main`. Check **Files changed**, verify the build and tests, then merge.

## Verification

In an independent checkout or temporary copy of the proposed branch, run the checks below.

```bash
npm ci
npm run check
npm run benchmark:sample
npm run benchmark:realistic
npm pack --dry-run
```

Verify that `dist/` matches the build, including new modules, declaration files and source maps. Review the package file list for local settings or generated reports. The optional [CI template](github-actions-ci.yml) is inactive until installed under `.github/workflows/`.

Keep the English, Turkish and Russian guides in sync. The test suite compares examples, settings, heading levels, table layouts and links. Review the meaning of each translation separately.

## Versioning

Keep pending work under `Unreleased` in [the changelog](../CHANGELOG.md). For a separate release, select a version, update the manifest and lockfile, review the package contents, and create the tag from the merged commit. Only publish to the npm registry if the maintainer intends a release and has access to the package scope.
