// Firestore security rules tests (run against the emulator: `npm test`).
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc, Timestamp, collection, query, where, getDocs } from "firebase/firestore";

let env: RulesTestEnvironment;
const anon = { firebase: { sign_in_provider: "anonymous" } };
const google = { firebase: { sign_in_provider: "google.com" } };
const alice = () => env.authenticatedContext("alice", google).firestore();
const bob = () => env.authenticatedContext("bob", google).firestore();
const robot = () => env.authenticatedContext("robot1", anon).firestore();
const robot2 = () => env.authenticatedContext("robot2", anon).firestore();
const nobody = () => env.unauthenticatedContext().firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-robomaker",
    firestore: { rules: readFileSync("../firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "projects/p1"), { owner: "alice", title: "RC", data: "{}", program: "UkJWTQ==" });
    await setDoc(doc(db, "projects/p2"), { owner: "bob", title: "Bob", data: "{}", program: "" });
    await setDoc(doc(db, "users/alice"), { name: "Alice", activeProject: "p1" });
  });
});

const project = (owner: string) => ({ owner, title: "x", data: "{}", program: "" });

async function pairRobot() {
  await assertSucceeds(setDoc(doc(robot(), "pairing/ABC123"), { device: "robot1", createdAt: serverTimestamp() }));
  await assertSucceeds(getDoc(doc(alice(), "pairing/ABC123")));
  await assertSucceeds(
    setDoc(doc(alice(), "devices/robot1"), {
      owner: "alice", users: ["alice"], name: "R", pairCode: "ABC123", pairedAt: serverTimestamp(),
    }),
  );
}

test("projects: owner only, people only", async () => {
  await assertSucceeds(getDoc(doc(alice(), "projects/p1")));
  await assertFails(getDoc(doc(bob(), "projects/p1")));
  await assertFails(getDoc(doc(nobody(), "projects/p1")));
  await assertSucceeds(setDoc(doc(alice(), "projects/n1"), project("alice")));
  await assertFails(setDoc(doc(alice(), "projects/n2"), project("bob")));
  await assertFails(setDoc(doc(robot(), "projects/n3"), project("robot1")), "robots cannot create projects");
  await assertFails(updateDoc(doc(alice(), "projects/p1"), { owner: "bob" }));
  await assertFails(deleteDoc(doc(bob(), "projects/p1")));
});

test("gallery: public read, author writes, robots cannot publish", async () => {
  const g = { owner: "alice", authorName: "A", title: "t", description: "", data: "{}" };
  await assertSucceeds(setDoc(doc(alice(), "gallery/g1"), g));
  await assertSucceeds(getDoc(doc(nobody(), "gallery/g1")));
  await assertFails(updateDoc(doc(bob(), "gallery/g1"), { title: "hacked" }));
  await assertFails(deleteDoc(doc(bob(), "gallery/g1")));
  await assertFails(setDoc(doc(robot(), "gallery/g2"), { ...g, owner: "robot1" }));
});

test("unpaired robot sees 'not found' for its own device doc, not permission denied", async () => {
  const snap = await assertSucceeds(getDoc(doc(robot(), "devices/robot1")));
  if (snap.exists()) throw new Error("should not exist");
});

test("pairing: robot creates code for itself only, with server time", async () => {
  await assertFails(setDoc(doc(robot(), "pairing/XYZ234"), { device: "robot2", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(robot(), "pairing/XYZ234"), { device: "robot1", createdAt: Timestamp.fromMillis(0) }));
  await assertFails(setDoc(doc(robot(), "pairing/XYZ234"), { device: "robot1", createdAt: serverTimestamp(), owner: "alice" }));
  await assertSucceeds(setDoc(doc(robot(), "pairing/XYZ234"), { device: "robot1", createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(robot2(), "pairing/XYZ234"), { device: "robot2", createdAt: serverTimestamp() }), "no overwrite");
});

test("claim: needs a valid code for that robot, cannot steal a paired robot", async () => {
  await setDoc(doc(robot(), "pairing/ABC123"), { device: "robot1", createdAt: serverTimestamp() });
  const base = { owner: "alice", users: ["alice"], name: "R", pairedAt: serverTimestamp() };
  await assertFails(setDoc(doc(alice(), "devices/robot2"), { ...base, pairCode: "ABC123" }), "code of another robot");
  await assertFails(setDoc(doc(robot(), "devices/robot1"), { ...base, owner: "robot1", pairCode: "ABC123" }), "robot cannot claim itself");
  await assertSucceeds(setDoc(doc(alice(), "devices/robot1"), { ...base, pairCode: "ABC123" }));
  await assertFails(setDoc(doc(bob(), "devices/robot1"), { ...base, owner: "bob", users: ["bob"], pairCode: "ABC123" }), "steal");
});

test("claim: expired code is rejected", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "pairing/OLD234"), { device: "robot1", createdAt: Timestamp.fromMillis(Date.now() - 16 * 60_000) });
  });
  await assertFails(
    setDoc(doc(alice(), "devices/robot1"), { owner: "alice", users: ["alice"], name: "R", pairCode: "OLD234", pairedAt: serverTimestamp() }),
  );
});

test("paired robot reads only its own doc (deployment snapshot), never projects", async () => {
  await pairRobot();
  await assertSucceeds(getDoc(doc(robot(), "devices/robot1")));
  await assertFails(getDoc(doc(robot(), "users/alice")));
  await assertFails(getDoc(doc(robot(), "projects/p1")));
  await assertFails(getDoc(doc(robot2(), "devices/robot1")), "another robot");
  await assertFails(updateDoc(doc(robot(), "projects/p1"), { title: "x" }));
});

test("deploy: owner writes the snapshot, robot cannot change it", async () => {
  await pairRobot();
  const dep = { deployRev: 1, deployedAt: serverTimestamp(), deployedProject: "p1", deployedTitle: "RC", deployedRevision: 3, program: "UkJWTQ==", panel: "null", settings: "null" };
  await assertSucceeds(updateDoc(doc(alice(), "devices/robot1"), dep));
  await assertFails(updateDoc(doc(bob(), "devices/robot1"), dep));
  await assertFails(updateDoc(doc(robot(), "devices/robot1"), { program: "" }));
});

test("device updates: robot only heartbeat fields, owner only name/active", async () => {
  await pairRobot();
  await assertSucceeds(updateDoc(doc(robot(), "devices/robot1"), { lastSeen: serverTimestamp(), fw: "0.1", vmVersion: 1, loadedProject: "p1", loadedRevision: 3, localIp: "192.168.1.5", apName: "RoboMaker-AB12" }));
  await assertFails(updateDoc(doc(robot(), "devices/robot1"), { owner: "robot1" }));
  await assertFails(updateDoc(doc(robot(), "devices/robot1"), { deployRev: 5 }));
  await assertSucceeds(updateDoc(doc(alice(), "devices/robot1"), { name: "Auto" }));
  await assertFails(updateDoc(doc(alice(), "devices/robot1"), { owner: "bob" }));
  await assertFails(updateDoc(doc(bob(), "devices/robot1"), { name: "mine" }));
  await assertSucceeds(getDocs(query(collection(alice(), "devices"), where("owner", "==", "alice"))));
  await assertFails(getDocs(query(collection(bob(), "devices"))));
  await assertFails(deleteDoc(doc(robot(), "devices/robot1")));
  await assertSucceeds(deleteDoc(doc(alice(), "devices/robot1")));
  await assertSucceeds(getDoc(doc(robot(), "devices/robot1")), "after unpair the robot sees 404 again");
});

test("sharing: others join with the robot's code, deploy, leave; owner manages", async () => {
  await pairRobot();
  const join = (who: ReturnType<typeof bob>, uid: string, code: string, users: string[]) =>
    updateDoc(doc(who, "devices/robot1"), { users, joinCode: code });
  await assertFails(join(bob(), "bob", "ABC123", ["alice", "bob", "carol"]), "only yourself");
  await assertFails(updateDoc(doc(bob(), "devices/robot1"), { users: ["alice", "bob"], joinCode: "NOPE23" }), "bad code");
  await assertFails(updateDoc(doc(bob(), "devices/robot1"), { users: ["bob"], joinCode: "ABC123" }), "cannot drop alice");
  await assertFails(updateDoc(doc(bob(), "devices/robot1"), { users: ["alice", "bob"], joinCode: "ABC123", owner: "bob" }), "cannot take over");
  await assertSucceeds(join(bob(), "bob", "ABC123", ["alice", "bob"]));
  await assertSucceeds(getDoc(doc(bob(), "devices/robot1")));
  await assertSucceeds(getDocs(query(collection(bob(), "devices"), where("users", "array-contains", "bob"))));
  const dep = { deployRev: 2, deployedAt: serverTimestamp(), deployedProject: "pb", deployedTitle: "B", deployedRevision: 1, program: "UkJWTQ==", panel: "null", settings: "null" };
  await assertSucceeds(updateDoc(doc(bob(), "devices/robot1"), dep), "member deploys");
  await assertFails(updateDoc(doc(bob(), "devices/robot1"), { owner: "bob" }));
  await assertFails(updateDoc(doc(bob(), "devices/robot1"), { users: ["bob"] }), "member cannot remove the owner");
  await assertFails(deleteDoc(doc(bob(), "devices/robot1")), "only the owner unpairs");
  await assertSucceeds(updateDoc(doc(bob(), "devices/robot1"), { users: ["alice"] }), "leave");
  await assertFails(getDoc(doc(bob(), "devices/robot1")));
  await assertSucceeds(join(bob(), "bob", "ABC123", ["alice", "bob"]));
  await assertFails(updateDoc(doc(alice(), "devices/robot1"), { users: ["alice", "bob", "carol"] }), "owner cannot add");
  await assertSucceeds(updateDoc(doc(alice(), "devices/robot1"), { users: ["alice"] }), "owner removes bob");
  await assertFails(getDoc(doc(bob(), "devices/robot1")));
});

test("sharing: legacy robot without users list", async () => {
  await setDoc(doc(robot(), "pairing/ABC123"), { device: "robot1", createdAt: serverTimestamp() });
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "devices/robot1"), { owner: "alice", name: "R", pairCode: "ABC123" });
  });
  await assertSucceeds(getDoc(doc(alice(), "devices/robot1")));
  await assertSucceeds(updateDoc(doc(bob(), "devices/robot1"), { users: ["bob"], joinCode: "ABC123" }));
  await assertSucceeds(getDoc(doc(bob(), "devices/robot1")));
});
