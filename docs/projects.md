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
- **Active project** – each device (ESP32) has one active project chosen by
  its owner. The ESP downloads it, stores it in flash and runs it offline.

## Versioning (minimal)

No version history for now. Three small things cover the real needs:

1. **Revision counter** – every save of a project increments `revision`.
   The device compares it with the revision it has and downloads only when
   it changed.
2. **Gallery snapshots are immutable** – a copied project never changes under
   the user's hands.
3. **Undo in the editor** (Blockly built-in) and a local autosave.

If needed later: "save as a copy" or a short list of named snapshots per
project. Not now.

## Data model (Firestore)

```
users/{uid}                 name
projects/{projectId}        owner, title, description,
                            blocks (Blockly JSON), panel (JSON), settings (sensors),
                            program (compiled .rbc, base64), vmVersion,
                            revision, updatedAt, copiedFrom?, publishedAs?
gallery/{galleryId}         same content as a project (snapshot) + author name,
                            sourceProject, publishedAt          – read-only
devices/{deviceId}          owner, name, activeProject, lastSeen, vmVersion
```

The compiled program is stored next to the blocks, so the ESP never needs the
compiler. When the VM version on a device differs from `vmVersion`, the web
app recompiles from blocks.
