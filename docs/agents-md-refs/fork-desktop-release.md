# Orca fork desktop release runbook

`onegaop/orca:main` is the release source. The only automatic release schedule is the daily ChatGPT task at 09:00 Asia/Shanghai. `fork-sync-upstream.yml` is manual-only. Use `fork-mac-release.yml` for formal releases from the verified source. Do not create another publishing schedule. Check published versions and running jobs before dispatching manually.

| Platform                    | Installer in GitHub Release | Update method                                                                                                                                                                           |
| --------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS Apple Silicon (arm64) | `orca-macos-arm64.dmg`      | Existing signed in-app update via `latest-mac.yml` and arm64 ZIP                                                                                                                        |
| macOS Intel (x64)           | `orca-macos-x64.dmg`        | Signed in-app update via merged `latest-mac.yml` and `Orca-<ver>-mac.zip` (Apple Development signed, not notarized; first jump from older ad-hoc Intel builds needs manual DMG install) |
| Windows (x64)               | Not published               | Excluded from all fork builds and releases. Keep historical Windows assets and upstream-only workflows.                                                                                 |

## Validate, then publish

Use GitHub Actions **Fork Desktop Release (macOS Apple Silicon and Intel)** on `main`. Supply the exact verified 40-character `source_sha`. Leave `version` empty to allocate the next version. A dry run builds and validates both installers without publishing a Release, creating a tag, or uploading to TestFlight.

```sh
gh workflow run fork-mac-release.yml -R onegaop/orca --ref main \
  -f source_sha="$VERIFIED_MAIN_SHA" -f dry_run=true
```

Check that both build jobs passed and uploaded artifacts from the same source and version. For an authorized manual release, after checking that the sync workflow has not already dispatched it and that `main` still points to that SHA, use the same command with `dry_run=false`. Set `skip_ios=true` when the authorization covers only macOS. Omitting it preserves the existing TestFlight upload after a successful macOS release. `fork-platform-builds.yml` is the reusable Intel build workflow and dispatching it by itself only creates Actions artifacts.

Before artifact upload, the Apple Silicon job unpacks the final arm64 updater ZIP into a private temporary directory, and the Intel job unpacks the final x64 updater ZIP and mounts the final `orca-macos-x64.dmg` read-only. Both run `config/scripts/desktop-distribution/macos/verify-fork-mac-app-signature.sh` to check the Orca and Orca Computer Use bundles (and Orca Agents when present) for strict signature validity, expected bundle IDs, the imported certificate fingerprint, non-ad-hoc designated requirements, and compatibility with the designated requirements recorded from the installed fork v1.4.322. The baseline binds both bundles to the established Apple Development certificate name and team. Signed dry runs exercise this gate on both architectures. Dry runs or standalone Intel dispatches without a configured certificate skip the identity gate with an ad-hoc fallback, and formal releases require the certificate for both Apple Silicon and Intel. If a signing identity change fails the gate, keep the previous Latest and review compatibility against the installed baseline before changing the requirement.

The release verifier also checks that Orca Agents, when present, matches the main executable's CPU architecture. The desktop search executable must match that architecture, and the other Darwin ripgrep must be absent from the desktop Resources directory. When a build includes a remote deployment template, each template target still has access to its own ripgrep.

The arm64 Actions artifact keeps release notes at its root and five files in `orca-release-out/`: `latest-mac.yml`, `Orca-<ver>-arm64-mac.zip`, `Orca-<ver>-arm64-mac.zip.blockmap`, `orca-macos-arm64.dmg`, and `orca-macos-arm64.dmg.blockmap`. The Intel Actions artifact provides `latest-mac.yml`, `Orca-<ver>-mac.zip`, `Orca-<ver>-mac.zip.blockmap`, `orca-macos-x64.dmg`, and `orca-macos-x64.dmg.blockmap`. The publish job runs `config/scripts/desktop-distribution/macos/merge-fork-mac-update-manifests.mjs` to verify SHA-512 checksums, byte sizes, and blockmaps for both architectures on disk and emit a merged dual-arch `latest-mac.yml`, checks the exact nine-asset inventory and uploaded digests on a draft, and checks the source again before making the Release public. Check that the published tag resolves to the intended SHA, the public installer links work without a GitHub login, and the merged `latest-mac.yml` and both arm64/x64 referenced assets are present. Report iOS TestFlight upload separately: accepted upload does not mean Apple has processed it. Build verification is not an installation or in-app update test.

If a build fails, keep the previous Latest and its update feed. For a job cancelled before runner assignment, check the annotations and retry the affected job only after the run finishes, provided nothing else is publishing the source. If main advances before publication, validate the new SHA and rerun for that SHA; never publish stale or mixed artifacts. Keep signing identities and the existing update feed unchanged.

After repeated Apple Silicon cancellations before runner assignment, a manual dispatch can set `apple_silicon_runner=xcode-27` to use GitHub's standard arm64 Xcode 27 image. The default `macos-26` applies to manual syncs and tag-triggered releases. Start the fallback only after the earlier run has finished, and build both architectures from the verified main SHA.

When changing the release workflow, update this runbook and the corresponding AGENTS.md guidance in the same change.
