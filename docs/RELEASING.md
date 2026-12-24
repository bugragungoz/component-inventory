# Releasing

## A beta

1. Bump the version everywhere: `package.json`, `packages/cinv/package.json`, `Cargo.toml`
   (`[workspace.package]`), `src-tauri/tauri.conf.json` (`version` and `bundle.windows.wix.version`,
   which is `1.0.0.N` for `1.0.0-beta.N` because MSI takes numbers only) and `extension/manifest.json`
   (`version` `1.0.0.N`, `version_name` `1.0.0-beta.N`). `npm run check:versions` says what is out of
   step.
2. Change "(not released)" in the heading of the CHANGELOG entry to the date, and update `docs/release-notes.md`.
3. Commit, open a PR and merge it into `master`. A push to `master` whose version has no release yet
   starts the release and creates the tag `v1.0.0-beta.N` on that commit. Pushing the tag by hand
   (`git tag v1.0.0-beta.N && git push origin v1.0.0-beta.N`) does the same.
4. `.github/workflows/release.yml` checks that the tag matches `package.json`, runs every job of
   `ci.yml` on that commit and then publishes the files those jobs built and tested (the MSI and NSIS
   installers and the extension zip, with `SHA256SUMS.txt`), with `docs/release-notes.md` as the text.
   When a check fails nothing is published; the next push to `master` tries again. On a push to
   `master` whose version is already released it does nothing.

   Betas are published as the latest release, not as pre-releases: the READMEs link to
   `releases/latest`, which skips pre-releases.
5. Install the MSI over the previous version on a real machine and open it once: the data must still be
   there, and `backups/` must hold the copy made before any migration.

## Signing (prepared, not switched on)

The installers are unsigned, so SmartScreen warns on first run. When the owner has a certificate:

- **Azure Trusted Signing** (cheapest for individuals): add a `signCommand` to
  `src-tauri/tauri.conf.json` under `bundle.windows`, for example
  `"signCommand": "trusted-signing-cli -e https://weu.codesigning.azure.net -a <account> -c <profile> %1"`,
  and give the build `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` and `AZURE_TENANT_ID` as secrets.
- **A code-signing certificate (.pfx)**: import it in the workflow (`certutil`), and set
  `bundle.windows.certificateThumbprint`, `digestAlgorithm: "sha256"` and `timestampUrl`
  (`http://timestamp.digicert.com`). Keep the `.pfx` and its password only in repository secrets.

Both sign the app exe, the MSI and the NSIS installer during `tauri build`. The installers are built in the
`windows` job of `ci.yml`: its build step needs the secrets as `env`, and the `ci` job of `release.yml`
has to pass them on (`secrets: inherit`). Nothing else changes.

The extension is distributed as a zip for "Load unpacked"; a store listing would need a developer
account and a privacy declaration (it reads shop pages only, sends nothing anywhere but the local app).

## The updater

The app asks GitHub Releases for a newer version at start (pre-releases count only while the running
version is one). On a click it downloads the installer of the kind it was installed with and checks it; on a
second click it closes and runs it (`src-tauri/src/update.rs`). A release has to keep to this, or the app can only offer its page:

- The tag is `v<version>` and the files keep the names that `tauri build` gives them, with dots for spaces:
  `Component.Inventory_<version>_x64-setup.exe`, `..._x64_en-US.msi`, `..._x64_tr-TR.msi`.
- GitHub lists a `sha256:` digest for each file; it does that by itself for uploaded files.
- `CHANGELOG.md` at the tag has a `## <version> (<date>)` heading; its text is shown before the download.

The checksum finds a file that arrived damaged. It does not protect against a GitHub account in foreign
hands; that needs signed installers.
