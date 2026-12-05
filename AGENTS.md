# Checks

- **Gate**: `pnpm check:changed` runs format, lint, typecheck, the tests that import your changes, and the ratchets your paths select, and prints only failures. Run it once when you are done editing (and again after a rebase or fix), then push. A pass is cached, so don't rerun it "to be sure", and don't also run `pnpm tc`, `pnpm lint`, or the full suite. Never `--no-verify`.
- **While iterating**: run only what you touched: `pnpm test <file.test.ts> --maxWorkers=2`, `pnpm tc:node|tc:web|tc:cli`, `pnpm exec oxlint <files>`, `pnpm exec oxfmt --write <files>`. Transitive tests and the full suite are CI's job ([details](.github/CONTRIBUTING.md#targeting-local-tests)).
- Run checks in the foreground with `timeout 900`. Don't background them and poll with `sleep`.
- Stacked PRs: `ORCA_CODE_QUALITY_BASE=<ref>` or `--base=<ref>`; `--base=HEAD` covers only uncommitted edits.
- CI: `gh pr checks --watch` or `gh run watch <id> --compact --exit-status` (no polling). Read failures with `gh run view <id> --log-failed`; for long logs, filter with `grep -nE "error|FAIL|✗"` instead of tailing.

# Repo Rules

- Ensure main is always releasable
- Never break the CI. If it's broken, merge fixes.
- **Tests are the exception.** Prove a change by running it (app via CDP screenshot, CLI, script), not by committing a test. Commit one only for logic where a silent regression is costly: parsers/codecs/round-trips, security boundaries (escaping, path traversal, auth, crypto), persistence/migrations/data loss, concurrency or state-machine invariants, cross-platform paths. It must call real code with minimal mocks, hardcode its expectations, and fail if the fix is reverted; prefer one invariant over many examples. Never test UI behavior ("button does X"), wiring/IPC glue, mock calls, copy, constants, or timing. Critical user flows belong in the golden E2E journeys (`tests/e2e/golden-journeys`), not unit tests. Delete low-value tests you touch instead of updating them. Perf contracts: `*.performance.test.*` only ([rules](./docs/agents-md-refs/test-antipatterns.md#perf-contracts)); more in [anti-patterns](./docs/agents-md-refs/test-antipatterns.md).

# Design System

All UI work — layout, color, typography, spacing, component selection, UX behavior — must follow [`docs/STYLEGUIDE.md`](./docs/STYLEGUIDE.md). Use the tokens defined in `src/renderer/src/assets/main.css` (the canonical source) and the shadcn primitives in `src/renderer/src/components/ui/`. Don't invent new color values, font sizes, or shadow tiers when a documented one already covers the role.

# Electron UI Validation

- Always run tests and agent-launched apps in the background with `ORCA_BACKGROUND_LAUNCH=1`.
- Never steal monitor focus or reveal test windows: no `show()`, `showInactive()`, `bringToFront()`, `app.focus()`, or OS activation. Use CDP screenshots of hidden renderers.
- Keep native-focus and visible-window tests paused on the user's desktop; run them on an isolated display or CI.
- Rebuild modified launch-policy code before running an app (stale build wrappers are not safe).
- Use the `$electron` skill and Playwright CDP for rendered Orca UI checks. Do not use computer-use for Orca UI validation.
- Rendered UI E2E checks need an explicit, reproducible viewport and state.
- Screenshot presentational components without Electron: `pnpm fixtures:shot <id>` ([fixtures](docs/agents-md-refs/component-fixtures.md)).
- Screenshots/GIFs: dev build with seeded data, fixtures or mockups only; never real data.

# Code Style

## Reuse Before Reimplementing

Before writing new logic at any scale extend or generalize it instead of building a parallel version.

## Avoid Comments

- Only use when code does not describe
- BE CONCISE. 1 LINE if possible (why not how)

## File and Module Naming

Never use vague names like `helpers`, `utils`, `common`, `misc`, or `shared-stuff` for files, folders, or modules. They carry zero info and tend to become dumping grounds. Name files after what they _actually_ contain — prefer the concrete domain concept (e.g. `tab-group-state.ts`, `terminal-orphan-cleanup.ts`) over the generic role (`tabs-helpers.ts`, `terminal-utils.ts`). If you find yourself reaching for `helpers`, the file probably has more than one responsibility and should be split, or there's a better name hiding in the code that describes what the functions operate on.

# First Class Citizens

Every change must consider these areas:

1. Cross-Platform Support (mac/linux/windows)
   - Guard platform-specific behavior at runtime; use platform-aware shortcuts, paths, and existing process wrappers. Before changing platform-specific code, processes, shells, shortcuts, paths, or native modules, read [`docs/agents-md-refs/cross-platform-support.md`](./docs/agents-md-refs/cross-platform-support.md).
2. Remote hosts
   - Features should work locally and on remote hosts
3. Mobile
4. Folder Workspaces
   - Don't assume every workspace is a git worktree.

# Footguns

## Git / GitHub

If changing code around `git`, `gh`, source-control, or review behavior read [`docs/agents-md-refs/git-workflow.md`](./docs/agents-md-refs/git-workflow.md).

## onegaop/orca fork: upstream sync and releases

For dispatch, platform assets and failure handling, read [the desktop release runbook](./docs/agents-md-refs/fork-desktop-release.md).

- Treat `stablyai/orca:main` as upstream and `onegaop/orca:main` as the only release source. Sync in an isolated workspace. Preserve the fork's Kiro V3 history, legacy GitLab 10.6.4, workspaces/project tree, and updater behavior. Resolve conflicts and test; never force-push main. Report optional upstream PRs with evidence; do not add them without approval.
- Codex Cloud can prepare merges, resolve conflicts, and run compatible compilation and regression checks. Read the candidate's Node/pnpm pins, verify the actual binaries, run the SQLite text-key round-trip (including embedded NUL), and fetch the last verified stable tag for `ORCA_CROSS_VERSION_BASELINE_REF` before the changed-scope gate. Cloud validation does not publish and cannot replace Apple-platform build or updater installation tests.
- Fork PR CI fetches the upstream `v1.4.199` migration fixture into its checkout and checks its pinned commit. The daemon crossing check still uses the latest released fork build.
- Keep `.github/workflows/fork-sync-upstream.yml` as the daily upstream sync (09:37 Asia/Shanghai) and `.github/workflows/fork-mac-release.yml` as the formal dual-architecture macOS release path. Reuse existing automation; check Latest and in-flight runs before dispatch. Dispatch from main with the exact verified `source_sha`; publish at most once per source SHA and preserve the last good release if validation fails.
- If GitHub repeatedly cancels the Apple Silicon build before runner assignment, the manual `apple_silicon_runner=xcode-27` fallback uses a standard arm64 runner. Finish the earlier run first and build both architectures from the same verified main SHA. Ordinary releases use `macos-26`.
- Gate formal publication on strict signature and installed-identity compatibility checks for Orca and Orca Computer Use inside the final arm64 updater ZIP, the final Intel x64 updater ZIP, and the final Intel x64 DMG (`verify-fork-mac-app-signature.sh`). Signed dry runs exercise the same checks.
- Each macOS desktop slice carries its own Darwin ripgrep. The release verifier checks it and the Orca Agents executable against the app architecture. Remote deployment templates keep ripgrep for each target.
- Preserve the arm64 artifact layout across build and publish jobs. Release notes are at the artifact root and the five arm64 assets are in `orca-release-out/`.
- Set `skip_ios=true` when manually dispatching a macOS-only release. The default preserves the existing TestFlight upload after a successful macOS release.
- Verify the public Latest tag/commit, signed macOS Apple Silicon and Intel DMGs, dual-arch updater ZIPs, merged dual-arch `latest-mac.yml` (`merge-fork-mac-update-manifests.mjs`) and referenced assets. Publish the Apple Silicon and Intel x64 installers and updater ZIPs together from the same verified source and version. Intel uses the same Apple Development certificate signing, `onegaop/orca` update feed, and verification gate as Apple Silicon (not notarized; upgrading from older ad-hoc Intel builds requires one manual DMG install before in-app updates apply). Do not build or publish unsigned Windows installers from the fork release workflows; re-enable Windows only with verified Authenticode signing. Make the Release public only after both installers, both updater ZIPs, and the merged `latest-mac.yml` pass verification. Keep the installed app identity and `onegaop/orca` update feed unchanged. Treat the macOS release and iOS upload as separate outcomes: an accepted TestFlight upload finishes the upload job; do not wait for Apple processing or call it ready to install. Never claim an actual client update unless it was tested.
- Report meaningful changes with Release, installer and workflow links. Keep signing and publishing credentials in the existing release system, never in Codex Cloud or repository files.
- When upstream sync, Cloud validation, or release behavior changes, update this section and any affected runbooks in the same commit or pull request. Document changes to schedules, workflow inputs, signing or update feeds, verification steps, and fallback paths before merging.
