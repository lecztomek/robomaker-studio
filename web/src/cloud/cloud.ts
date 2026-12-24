// Cloud storage: Google sign-in + Firestore (see docs/projects.md).
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import {
  addDoc, arrayRemove, arrayUnion, collection, increment, deleteDoc, doc, getDoc, getDocs, getFirestore, limit, orderBy, query,
  serverTimestamp, setDoc, updateDoc, where, type Timestamp,
} from "firebase/firestore";
import { firebaseConfig } from "./config.ts";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/** Everything needed to open a project in the editor (stored as JSON text). */
export interface ProjectData {
  blocks: unknown;
  panel: unknown;
  settings: unknown;
}

export interface CloudProject {
  id: string;
  title: string;
  updatedAt: Date | null;
  revision: number;
  changed: boolean; // edited since this revision was made
  publishedAs?: string;
  copiedFrom?: string;
}

export interface GalleryItem {
  id: string;
  title: string;
  description: string;
  authorName: string;
  owner: string;
  revision: number;
  publishedAt: Date | null;
}

export const VM_VERSION = 1;

const date = (t: unknown) => (t ? (t as Timestamp).toDate() : null);

export function currentUser(): User | null {
  return auth.currentUser;
}

export function onUser(cb: (u: User | null) => void) {
  return onAuthStateChanged(auth, cb);
}

export async function signIn() {
  const { user } = await signInWithPopup(auth, new GoogleAuthProvider());
  await setDoc(doc(db, "users", user.uid), { name: user.displayName ?? "" }, { merge: true });
}

export const logOut = () => signOut(auth);

function uid(): string {
  const u = auth.currentUser;
  if (!u) throw new Error("Nie jesteś zalogowany.");
  return u.uid;
}

// ------------------------------------------------------------- projects ---

export async function listProjects(): Promise<CloudProject[]> {
  const snap = await getDocs(query(collection(db, "projects"), where("owner", "==", uid())));
  return snap.docs
    .map((d) => ({
      id: d.id,
      title: d.get("title") ?? "",
      updatedAt: date(d.get("updatedAt")),
      revision: d.get("revision") ?? 1,
      changed: d.get("changed") ?? false,
      publishedAs: d.get("publishedAs"),
      copiedFrom: d.get("copiedFrom"),
    }))
    .sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0));
}

export async function loadProject(id: string): Promise<{ title: string; data: ProjectData; revision: number; changed: boolean } | null> {
  const d = await getDoc(doc(db, "projects", id));
  if (!d.exists()) return null;
  return { title: d.get("title"), data: JSON.parse(d.get("data")), revision: d.get("revision") ?? 1, changed: d.get("changed") ?? false };
}

export async function createProject(title: string, data: ProjectData, program = "", copiedFrom?: string) {
  const ref = await addDoc(collection(db, "projects"), {
    owner: uid(),
    title,
    data: JSON.stringify(data),
    program,
    vmVersion: VM_VERSION,
    revision: 1,
    updatedAt: serverTimestamp(),
    ...(copiedFrom ? { copiedFrom } : {}),
  });
  return ref.id;
}

/** `program` is the compiled .rbc as base64 ("" when the blocks do not compile). */
export async function saveProject(id: string, title: string, data: ProjectData, program: string) {
  await updateDoc(doc(db, "projects", id), {
    title,
    data: JSON.stringify(data),
    program,
    vmVersion: VM_VERSION,
    changed: true, // autosave keeps the version; a new one is made on "Wgraj" / publish
    updatedAt: serverTimestamp(),
  });
}

/** Makes the saved state a new version (before deploying or publishing edited work). */
export async function newRevision(id: string) {
  await updateDoc(doc(db, "projects", id), { revision: increment(1), changed: false });
}

export async function deleteProject(id: string) {
  await deleteDoc(doc(db, "projects", id));
}

// --------------------------------------------------------------- active ---

// -------------------------------------------------------------- devices ---
// See docs/device-cloud.md.

export interface Device {
  id: string;
  name: string;
  lastSeen: Date | null;
  deployRev: number | null;
  deployedProject: string | null;
  deployedTitle: string;
  deployedRevision: number | null;
  loadedProject: string | null;
  loadedRevision: number | null;
  fw: string;
  localIp: string;
  apName: string;
  /** I claimed it (may unpair it); otherwise I joined with its code. */
  mine: boolean;
  /** How many people use it (owner included). */
  people: number;
}

export const PAIR_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** "abc-123" → "ABC123", or null when it cannot be a pairing code. */
export function normalizeCode(input: string): string | null {
  const c = input.toUpperCase().replace(/[\s-]/g, "");
  return c.length === 6 && [...c].every((ch) => PAIR_ALPHABET.includes(ch)) ? c : null;
}

/** Robots I claimed or joined (shared robots, docs/device-cloud.md). */
export async function listDevices(): Promise<Device[]> {
  const me = uid();
  const devices = collection(db, "devices");
  const [owned, joined] = await Promise.all([
    getDocs(query(devices, where("owner", "==", me))),
    // Denied while the old rules (before sharing) are deployed: then only own robots.
    getDocs(query(devices, where("users", "array-contains", me))).then((s) => s.docs, () => []),
  ]);
  const seen = new Map<string, (typeof owned.docs)[number]>();
  for (const d of [...owned.docs, ...joined]) seen.set(d.id, d);
  return [...seen.values()].map((d) => {
    const users = (d.get("users") as string[] | undefined) ?? [];
    return {
      id: d.id,
      name: d.get("name") ?? "Robot",
      lastSeen: date(d.get("lastSeen")),
      deployRev: d.get("deployRev") ?? null,
      deployedProject: d.get("deployedProject") ?? null,
      deployedTitle: d.get("deployedTitle") ?? "",
      deployedRevision: d.get("deployedRevision") ?? null,
      loadedProject: d.get("loadedProject") ?? null,
      loadedRevision: d.get("loadedRevision") ?? null,
      fw: d.get("fw") ?? "",
      localIp: d.get("localIp") ?? "",
      apName: d.get("apName") ?? "",
      mine: d.get("owner") === me,
      people: new Set([d.get("owner"), ...users]).size,
    };
  });
}

/**
 * Enter the code shown by the robot: claims a new robot, or joins one that someone already uses.
 * Returns whether we joined an existing robot. The code stays valid for others until it expires.
 */
export async function claimDevice(code: string, name: string): Promise<{ device: string; joined: boolean }> {
  const p = await getDoc(doc(db, "pairing", code)).catch(() => null);
  if (!p?.exists()) throw new Error("Nie ma takiego kodu. Sprawdź kod na stronie robota albo w jego panelu (ważny ok. 15 minut).");
  const device = p.get("device") as string;
  const me = uid();
  try {
    await setDoc(doc(db, "devices", device), { owner: me, users: [me], name, pairCode: code, pairedAt: serverTimestamp() });
    return { device, joined: false };
  } catch {
    // already someone's robot: join it
  }
  try {
    await updateDoc(doc(db, "devices", device), { users: arrayUnion(me), joinCode: code });
    return { device, joined: true };
  } catch {
    throw new Error("Nie udało się połączyć – kod wygasł albo już używasz tego robota.");
  }
}

export async function renameDevice(id: string, name: string) {
  await updateDoc(doc(db, "devices", id), { name });
}

/** The owner unpairs the robot for everyone; anyone else only stops using it. */
export async function unpairDevice(id: string, mine: boolean) {
  if (mine) await deleteDoc(doc(db, "devices", id));
  else await updateDoc(doc(db, "devices", id), { users: arrayRemove(uid()) });
}

export interface Deployment {
  projectId: string;
  title: string;
  revision: number;
  program: string; // base64 .rbc
  panel: unknown;
  settings: unknown;
}

/** "📤 Wgraj na robota": copies a snapshot of the project into the robot's document (docs/device-cloud.md). */
export async function deploy(deviceId: string, d: Deployment) {
  await updateDoc(doc(db, "devices", deviceId), {
    deployRev: Date.now(),
    deployedAt: serverTimestamp(),
    deployedProject: d.projectId,
    deployedTitle: d.title,
    deployedRevision: d.revision,
    program: d.program,
    panel: JSON.stringify(d.panel ?? null),
    settings: JSON.stringify(d.settings ?? null),
  });
}

// -------------------------------------------------------------- gallery ---

export async function listGallery(): Promise<GalleryItem[]> {
  const snap = await getDocs(query(collection(db, "gallery"), orderBy("publishedAt", "desc"), limit(100)));
  return snap.docs.map((d) => ({
    id: d.id,
    title: d.get("title") ?? "",
    description: d.get("description") ?? "",
    authorName: d.get("authorName") ?? "",
    owner: d.get("owner"),
    revision: d.get("revision") ?? 1,
    publishedAt: date(d.get("publishedAt")),
  }));
}

export async function loadGallery(id: string): Promise<{ title: string; data: ProjectData } | null> {
  const d = await getDoc(doc(db, "gallery", id));
  if (!d.exists()) return null;
  return { title: d.get("title"), data: JSON.parse(d.get("data")) };
}

/** Publishes a read-only snapshot; publishing again replaces the previous snapshot. */
export async function publish(projectId: string, title: string, description: string, data: ProjectData) {
  const user = auth.currentUser!;
  const p = await getDoc(doc(db, "projects", projectId));
  const snapshot = {
    owner: user.uid,
    authorName: (user.displayName ?? "").split(" ")[0],
    title,
    description,
    data: JSON.stringify(data),
    sourceProject: projectId,
    revision: p.get("revision") ?? 1,
    vmVersion: VM_VERSION,
    publishedAt: serverTimestamp(),
  };
  const old = p.get("publishedAs") as string | undefined;
  if (old) {
    try {
      await setDoc(doc(db, "gallery", old), snapshot);
      return old;
    } catch {
      /* removed meanwhile → publish anew */
    }
  }
  const ref = await addDoc(collection(db, "gallery"), snapshot);
  await updateDoc(doc(db, "projects", projectId), { publishedAs: ref.id });
  return ref.id;
}

export async function unpublish(galleryId: string, projectId?: string) {
  await deleteDoc(doc(db, "gallery", galleryId));
  if (projectId) await updateDoc(doc(db, "projects", projectId), { publishedAs: null });
}
