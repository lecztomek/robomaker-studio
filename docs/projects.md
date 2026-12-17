# Projects, gallery and devices

Status: agreed direction. Kept deliberately simple.

## Rules

- **My projects** – owned by the user, editable, private.
- **Gallery (public projects)** – read-only snapshots. Nobody edits a public
  project, not even its author.
- **Publish** = make a snapshot of my project and put it in the gallery.
  Publishing again creates a new snapshot that replaces the old one in the
  gallery (the author's own project keeps being editable).
- **Copy to my projects** = the only way to use a gallery project. The copy is
  fully mine and remembers where it came from (`copiedFrom`).
- **Wgraj na robota** – explicit: the owner sends a snapshot of the open
  project version (program, panel, calibration) to chosen robot(s). Saving a
  project never changes what a robot runs. The ESP stores the snapshot in
  flash and runs it offline (docs/device-cloud.md).

## Versioning (minimal)

No version history for now. Three small things cover the real needs:

1. **Revision counter** – autosave does *not* make versions (it only sets
   `changed: true`). A new `revision` (+1, `changed: false`) is made when edited
   work is sent to a robot ("📤 Wgraj") or published. The UI shows
   "wersja N + zmiany" while there are edits since version N.
2. **Gallery snapshots are immutable** – a copied project never changes under
   the user's hands.
3. **Undo in the editor** (Blockly built-in) and a local autosave.

If needed later: "save as a copy" or a short list of named snapshots per
project. Not now.

## Data model (Firestore)

```
users/{uid}                 name                         (owner only)
projects/{projectId}        owner, title, data, program, vmVersion, updatedAt,
                            copiedFrom?, publishedAs?    (owner only)
gallery/{galleryId}         owner, authorName, title, description, data,
                            sourceProject, vmVersion, publishedAt
                            (everyone reads, author replaces/removes)
devices/{deviceId}          owner, name, deployment snapshot, status   (docs/device-cloud.md)
```

`data` is the editor content as JSON text (`{blocks, panel, settings}`):
Firestore cannot store Blockly's nested arrays directly, and one string keeps
the snapshot atomic. `program` is the compiled `.rbc` in base64 (empty when
the blocks have errors); "Wgraj na robota" copies it into the robot's document.
Security rules: `firestore.rules` in the repo root (paste into the Firebase
console → Firestore → Rules, or `firebase deploy --only firestore:rules`).

The compiled program is stored next to the blocks, so the ESP never needs the
compiler. When the VM version on a device differs from `vmVersion`, the web
app recompiles from blocks.
