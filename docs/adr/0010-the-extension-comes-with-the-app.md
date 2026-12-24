# 0010. The browser extension comes with the app

- Status: accepted
- Date: 2026-12-24

## Context

The extension was a zip beside the installers. It had to be unzipped into a folder of one's own, and again
for every version, so an old copy stayed in use without a sign. It could only be switched off in the
extension page of the browser. It is not published in a store (an owner's decision), and browsers let no
program add an extension that is not from a store.

## Decision

- The installers put the extension into `extension` beside the app. The browser loads it from there with
  "Load unpacked", once; the settings of the app show the steps and the path. An update of the app replaces
  the files, and the browser takes them at its next start. Nothing is copied into another folder, so there
  is one version of it on the computer. In a per-machine install only an administrator can change the files.
- The manifest has a `key`, so the id does not depend on the folder. Only the public key exists; nothing
  is signed with it.
- The extension has a menu with a switch for the panel and one for each shop. That needs the permission
  `storage`, its only one. The app has its own switch for lists that arrive; a list that arrives while it is
  off is offered, not lost.
- An older copy loaded from another folder has another id and would show a second panel; the new one takes
  it away from the page.

## Consequences

- `npm run build:web` builds the extension too, and the shell compiles only when `extension/dist` is there
  (`npm run ext:build`; `npm run dev` does it).
- A shop page that was open while the extension was updated or reloaded shows no panel until the page is
  reloaded: its old script stops as soon as it notices.
- Uninstalling the app removes the folder; the browser then shows an error on the extension's card until
  it is removed there.
