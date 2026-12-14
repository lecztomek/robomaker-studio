# Device ↔ cloud protocol (pairing, active project)

The ESP cannot sign in with Google, so it uses **Firebase Anonymous Auth**:
its anonymous `uid` is the device id. The user claims the device on the web
with a short **pairing code**. All access goes through `firestore.rules`.

Firebase console prerequisite: Authentication → Sign-in method → **Anonymous** enabled.

## Firestore documents

```
pairing/{code}       device (= device uid), createdAt (server time)       written by ESP
devices/{deviceUid}  owner, name, pairCode, pairedAt,                     created by web (claim)
                     activeProject, activeRev,                            written by web
                     lastSeen, fw, vmVersion,                             written by ESP
                     loadedProject, loadedRevision
users/{uid}          activeProject                                        (web, as before)
projects/{id}        program (base64 .rbc), vmVersion, title, revision    ESP reads with a field mask
```

`activeRev` is a number that changes whenever the program the device must run
changes (the web sets it to `Date.now()` when the active project is chosen or
saved). The ESP polls only `devices/{uid}` (1 read) and downloads the project
only when `activeProject`/`activeRev` differ from its cached copy.
Default poll period: 20 s (≈ 4 300 reads/day per online device; free tier is 50 000).

Pairing code: 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, shown as
`ABC-123` (stored without the dash), valid 15 minutes.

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
   - **200 → paired.** Read `owner`, `name`, `activeProject`, `activeRev`.
4. **Download.** When `activeProject`/`activeRev` differ from the cache:
   `GET …/documents/projects/{activeProject}?mask.fieldPaths=program&mask.fieldPaths=title&mask.fieldPaths=vmVersion&mask.fieldPaths=revision`,
   base64-decode `program`, verify with RoboVM, store in LittleFS, restart the VM.
   Empty `program` = blocks have errors → keep the previous program, report it.
5. **Heartbeat** every 5 min and after each download: commit with `update` of `devices/{uid}` fields
   `fw`, `vmVersion`, `loadedProject`, `loadedRevision`
   (`updateMask.fieldPaths` = those four),
   `currentDocument.exists=true` and transform `lastSeen` = `REQUEST_TIME`.
6. **Unpairing.** The owner deletes `devices/{uid}` → next poll gets 404 → back to
   pairing. The cached program stays and keeps running offline.

Offline: without WiFi or cloud, the ESP runs the cached program from LittleFS.

## Web flow

"📁 Projekty → 🤖 Moje roboty": enter the code → read `pairing/{code}` →
create `devices/{deviceUid}` with `{owner, name, pairCode, pairedAt, activeProject, activeRev}`
→ delete `pairing/{code}`. Setting a project active (or saving the active
project) updates `activeProject`/`activeRev` on all of the user's devices.

## Versions

Every save of a project increments `projects/{id}.revision` (shown as
"wersja N" in the editor, project list and gallery). The robot reports
`loadedProject`/`loadedRevision`, so "🤖 Roboty" shows whether it runs the
latest version. The web app shows its own build (`vX.Y.Z · commit · date`)
next to the logo; the ESP page shows the firmware version.
