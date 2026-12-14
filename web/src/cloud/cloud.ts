// Cloud storage: Google sign-in + Firestore (see docs/projects.md).
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, getFirestore, limit, orderBy, query,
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
  publishedAs?: string;
  copiedFrom?: string;
}

export interface GalleryItem {
  id: string;
  title: string;
  description: string;
  authorName: string;
  owner: string;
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
      publishedAs: d.get("publishedAs"),
      copiedFrom: d.get("copiedFrom"),
    }))
    .sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0));
}

export async function loadProject(id: string): Promise<{ title: string; data: ProjectData } | null> {
  const d = await getDoc(doc(db, "projects", id));
  if (!d.exists()) return null;
  return { title: d.get("title"), data: JSON.parse(d.get("data")) };
}

export async function createProject(title: string, data: ProjectData, program = "", copiedFrom?: string) {
  const ref = await addDoc(collection(db, "projects"), {
    owner: uid(),
    title,
    data: JSON.stringify(data),
    program,
    vmVersion: VM_VERSION,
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
    updatedAt: serverTimestamp(),
  });
}

export async function deleteProject(id: string) {
  await deleteDoc(doc(db, "projects", id));
}

// --------------------------------------------------------------- active ---

export async function getActive(): Promise<string | null> {
  const d = await getDoc(doc(db, "users", uid()));
  return (d.exists() && d.get("activeProject")) || null;
}

export async function setActive(id: string | null) {
  await setDoc(doc(db, "users", uid()), { activeProject: id }, { merge: true });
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
