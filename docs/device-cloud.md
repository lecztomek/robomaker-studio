# Device ↔ cloud protocol (pairing, deploying a project)

The ESP cannot sign in with Google, so it uses **Firebase Anonymous Auth**:
its anonymous `uid` is the device id. The user claims the device on the web
with a short **pairing code**. All access goes through `firestore.rules`.

Firebase console prerequisite: Authentication → Sign-in method → **Anonymous** enabled.

## Firestore documents

```
pairing/{code}       device (= device uid), createdAt (server time)       written by ESP
devices/{deviceUid}  owner, users[], name, pairCode, pairedAt,          created by web (claim)
                     users[], joinCode                                    web: others join (sharing)
                     deployRev, deployedAt, deployedProject,              written by web on
                     deployedTitle, deployedRevision,                     "📤 Wgraj na robota"
                     program, panel, settings                             (the deployment)
                     lastSeen, fw, vmVersion,                             written by ESP
                     loadedProject, loadedRevision, localIp, apName
```

**Deploying is explicit.** Saving a project never changes what a robot runs.
"📤 Wgraj na robota" copies a *snapshot* of the open project into the robot's
own document: `program` (base64 .rbc), `panel` (JSON text of the panel,
docs/device-panel.md), `settings` (JSON text of the calibration),
`deployedProject`/`deployedTitle`/`deployedRevision`, and sets `deployRev`
to `Date.now()`. The robot therefore never reads `projects/`.

The ESP polls `devices/{uid}` with a field mask (`owner`, `name`, `deployRev`)
and fetches the deployment fields only when `deployRev` differs from its cache.
Default poll period: 20 s (≈ 4 300 reads/day per online device; free tier is 50 000).

Pairing code: 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, shown as
`ABC-123` (stored without the dash), valid 15 minutes.

## Sharing a robot

Several people can use one robot. `owner` claimed it and is the only one who can unpair it
(delete the doc) or remove others from `users`. Everyone in `users` can deploy, rename it and
see it in "🤖 Roboty". The robot keeps a fresh pairing code **also while paired** (rotated before
it expires, the old `pairing/{code}` is deleted) and shows it on its status page and in the
panel header (👥). Entering that code on the web claims the robot if nobody has it, otherwise
adds yourself: `update` with `users: arrayUnion(me)` and `joinCode: code` – the rules check the
code is a fresh one of this robot and that only you were added. A member leaves with
`arrayRemove(me)`. Robots claimed before sharing have no `users`; they keep working and the
first join creates the list.

## ESP flow

All REST calls use `key=<apiKey>` from the public web config.

1. **Identity.** If NVS has no refresh token:
   `POST https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=KEY`
   body `{"returnSecureToken":true}` → `idToken`, `refreshToken`, `localId` (= uid).
   Store `refreshToken` and `uid`.
2. **Token.** Before calls, if the id token is missing or expires within 5 min:
   `POST https://securetoken.googleapis.com/v1/token?key=KEY`,
   `Content-Type: application/x-www-form-urlencoded`,
   body `grant_type=refresh_token&refresh_token=…` → `id_token`, `expires_in`.
   On HTTP 400 (token revoked / user deleted) → forget identity, go to 1.
3. **Device doc.** `GET https://firestore.googleapis.com/v1/projects/robomaker-studio/databases/(default)/documents/devices/{uid}`
   with `Authorization: Bearer <idToken>`.
   - **404 → unpaired.** If there is no pairing code younger than 14 min, create one:
     `POST …/documents:commit` with
     ```json
     {"writes":[{"update":{"name":"projects/robomaker-studio/databases/(default)/documents/pairing/ABC123",
                           "fields":{"device":{"stringValue":"<uid>"}}},
                 "currentDocument":{"exists":false},
                 "updateTransforms":[{"fieldPath":"createdAt","setToServerValue":"REQUEST_TIME"}]}]}
     ```
     (on 409/400 "already exists" pick another code). Show the code on the local
     page and the serial console; poll every 5 s.
   Poll with `?mask.fieldPaths=owner&mask.fieldPaths=name&mask.fieldPaths=deployRev`.
   - **200 → paired.** Read `owner`, `name`, `deployRev` (integer, may be absent = nothing deployed).
     Keep a pairing code as above (for others to join, see "Sharing a robot").
4. **Download.** When `deployRev` differs from the cached one:
   `GET …/documents/devices/{uid}?mask.fieldPaths=deployRev&mask.fieldPaths=deployedProject&mask.fieldPaths=deployedTitle&mask.fieldPaths=deployedRevision&mask.fieldPaths=program&mask.fieldPaths=panel&mask.fieldPaths=settings`,
   base64-decode `program`, verify with RoboVM, store program + panel + settings +
   meta in LittleFS, restart the VM, reload the panel. The web never deploys a
   program with errors.
5. **Heartbeat** every 5 min and after each download: commit with `update` of `devices/{uid}` fields
   `fw`, `vmVersion`, `loadedProject` (= deployedProject), `loadedRevision` (= deployedRevision),
   `localIp` (address in the home WiFi, for the panel link/QR on the web) and `apName`
   (the robot's own WiFi `RoboMaker-XXXX`); also sent right away when the local IP changes
   (`updateMask.fieldPaths` = those four),
   `currentDocument.exists=true` and transform `lastSeen` = `REQUEST_TIME`.
6. **Unpairing.** The owner deletes `devices/{uid}` → next poll gets 404 → back to
   pairing. The cached program stays and keeps running offline.

Offline: without WiFi or cloud, the ESP runs the cached program from LittleFS.

## Web flow

"🤖 Roboty": enter the code → read `pairing/{code}` →
create `devices/{deviceUid}` with `{owner, users: [owner], name, pairCode, pairedAt}`,
or, when the robot is already someone's, join it (see "Sharing a robot"). The code is not
deleted: others may still use it until it expires. "📤 Wgraj" (Robot tab next to the simulator) saves the
project, compiles it and writes the deployment to the chosen robot(s).

## Versions

Every save of a project increments `projects/{id}.revision` (shown as
"wersja N" in the editor, project list and gallery). The robot reports
`loadedProject`/`loadedRevision`, so "🤖 Roboty" shows whether it already
runs what was deployed, and whether the project has newer versions since. The web app shows its own build (`vX.Y.Z · commit · date`)
next to the logo; the ESP page shows the firmware version.
