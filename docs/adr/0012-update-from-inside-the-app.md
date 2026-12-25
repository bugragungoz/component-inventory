# 0012. The app updates itself, without the updater plugin

- Status: accepted
- Date: 2026-12-24

## Context

A new version was only pointed out, with a link to its page. The owner's rules (`docs/design/desktop-ui/updates.md`)
want it loaded and installed from inside the program. The updater of Tauri needs a signing key and a
`latest.json` in every release; the owner put signing last.

## Decision

- The app reads the releases of its own repository on GitHub, as it did before. It offers the installer of the
  same kind as the running copy (setup, or MSI in its language). A copy that no installer made is sent to the page, and so is
  one for which the release has no file; the app says which of the two it is.
- GitHub is told the name of the app only, not its version.
- A file is taken only over https from GitHub, with the size and the SHA-256 that GitHub gives for it. A release
  file without a checksum is not offered.
- Nothing is loaded without a click, and nothing is installed without a second one.
- The setup ends a running app without waiting for it, which could cut off the last backup. So the app starts a
  copy of itself as a helper, closes in the usual way, and the helper starts the installer when the app is gone. The
  helper locks the file and checks it again right before that.
- When the installation is cancelled or fails, the old version opens again and says why. "Try again" repeats the step
  that failed; the downloaded file is used again while it is there and unchanged.

## Consequences

- The checksum finds a file that is broken or was changed on the way. It does not help when the account on GitHub
  itself is taken over; only signed installers would.
- Releases must keep the names of their files (`docs/RELEASING.md`), or no update is offered.
- Whoever has beta.8 or older updates by hand once more.
- When the database cannot be opened, the app does not look for a new version; the start screen stays.
