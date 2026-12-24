# 0006. Versions and releases

- Status: accepted
- Date: 2026-10-03

## Decision

- The rebuilt app is `1.0.0-beta.N` until the owner accepts it. `package.json`, `src-tauri/tauri.conf.json`
  and every `Cargo.toml` in the workspace carry the same version; `tools/check-versions.mjs` fails CI when
  they differ.
- Windows Installer (MSI) versions must be numeric, so `bundle.windows.wix.version` is set to
  `1.0.0.N` for `1.0.0-beta.N`.
- Releases are tagged `vX.Y.Z[-beta.N]`; `.github/workflows/release.yml` builds the MSI, the NSIS
  installer and the extension zip and attaches them. `CHANGELOG.md` gets one section per release.
- Amended 2026-10-23: a push to `master` whose version has no release yet also releases it, creating
  the tag on that commit, so that merging the version bump is the whole release (the owner's
  decision). A pushed tag still works.
- Amended 2026-12-23: a release needs passing checks. `release.yml` runs the CI jobs itself and publishes
  the installers they built and tested; before, it built its own, and 1.0.0-beta.5 was published while CI on
  the same commit had failed. Releases are no longer marked as pre-releases, because `releases/latest`,
  where the READMEs send people, skips those and still offered beta.4.
- Code signing is prepared (`bundle.windows.certificateThumbprint` and `signCommand` are documented in
  `docs/RELEASING.md`) and done last, by the owner's decision.
