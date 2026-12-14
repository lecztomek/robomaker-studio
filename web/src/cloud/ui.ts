// Account button, cloud autosave and the "Projekty" dialog (My projects / Gallery).
import * as cloud from "./cloud.ts";
import type { ProjectData } from "./cloud.ts";

export interface Editor {
  /** Current project as shown in the editor. */
  current(): { id?: string; title: string; data: ProjectData };
  /** Replace the editor contents. id = cloud project id (undefined → local only). */
  open(title: string, data: ProjectData, id?: string): void;
  /** Compiled program as base64, "" when the blocks have errors. */
  program(): string;
  /** Remember the cloud id of the current project. */
  setId(id: string | undefined): void;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const when = (d: Date | null) =>
  d ? d.toLocaleString("pl-PL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

export class CloudUi {
  private ed: Editor;
  private lastSaved = "";
  private timer = 0;
  private active: string | null = null;
  private tab: "mine" | "gallery" = "mine";

  constructor(ed: Editor) {
    this.ed = ed;
    $("account").addEventListener("click", () => this.accountClick());
    $("projectsBtn").addEventListener("click", () => this.openDialog());
    document.querySelectorAll<HTMLButtonElement>("#projectsDialog .ptabs button").forEach((b) =>
      b.addEventListener("click", () => {
        this.tab = b.dataset.ptab as "mine" | "gallery";
        this.renderList();
      }),
    );
    $("newProject").addEventListener("click", () => this.newProject());
    $("publishBtn").addEventListener("click", () => this.publishCurrent());
    cloud.onUser((u) => this.userChanged(u?.displayName ?? null, u?.photoURL ?? null, !!u));
    this.status("local");
  }

  // ------------------------------------------------------------- account ---

  private async accountClick() {
    if (cloud.currentUser()) {
      if (confirm("Wylogować się? Projekt zostanie w tej przeglądarce.")) await cloud.logOut();
      return;
    }
    try {
      await cloud.signIn();
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      if (!code.includes("popup-closed") && !code.includes("cancelled")) alert("Nie udało się zalogować: " + (e as Error).message);
    }
  }

  private async userChanged(name: string | null, photo: string | null, signedIn: boolean) {
    const btn = $("account");
    btn.innerHTML = signedIn
      ? `${photo ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer">` : "👤"} ${esc((name ?? "").split(" ")[0])}`
      : "🔑 Zaloguj przez Google";
    btn.title = signedIn ? "Wyloguj" : "Zapisuj projekty w chmurze";
    $("publishBtn").hidden = !signedIn;
    $("newProject").hidden = !signedIn;
    if (!signedIn) {
      this.active = null;
      this.ed.setId(undefined);
      this.status("local");
      return;
    }
    try {
      this.active = await cloud.getActive();
      const cur = this.ed.current();
      if (cur.id) {
        const p = await cloud.loadProject(cur.id).catch(() => null);
        if (p) {
          this.lastSaved = this.snapshot();
          this.status("saved");
          return;
        }
      }
      // Local project → first upload to the account.
      const id = await cloud.createProject(cur.title, cur.data, this.ed.program());
      this.ed.setId(id);
      this.lastSaved = this.snapshot();
      if (!this.active) await this.makeActive(id);
      this.status("saved");
    } catch (e) {
      this.status("error", (e as Error).message);
    }
  }

  // ------------------------------------------------------------ autosave ---

  private snapshot() {
    const c = this.ed.current();
    return JSON.stringify([c.title, c.data]);
  }

  /** Call after every local save. */
  changed() {
    if (!cloud.currentUser() || !this.ed.current().id) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), 1500);
  }

  private async flush() {
    const c = this.ed.current();
    const snap = this.snapshot();
    if (!c.id || snap === this.lastSaved) return this.status("saved");
    this.status("saving");
    try {
      await cloud.saveProject(c.id, c.title, c.data, this.ed.program());
      this.lastSaved = snap;
      this.status("saved");
    } catch (e) {
      this.status("error", (e as Error).message);
    }
  }

  private status(s: "local" | "saving" | "saved" | "error", detail = "") {
    const el = $("cloudStatus");
    el.className = "cloud-status " + s;
    el.textContent = { local: "💾 w przeglądarce", saving: "☁ zapisuję…", saved: "☁ zapisano", error: "⚠ błąd zapisu" }[s];
    el.title = detail || { local: "Zaloguj się, żeby zapisywać w chmurze", saving: "", saved: "Zapisano na koncie", error: "" }[s];
  }

  // -------------------------------------------------------------- dialog ---

  private openDialog() {
    this.tab = cloud.currentUser() ? "mine" : "gallery";
    $<HTMLDialogElement>("projectsDialog").showModal();
    this.renderList();
  }

  private async renderList() {
    document.querySelectorAll<HTMLButtonElement>("#projectsDialog .ptabs button").forEach((b) =>
      b.classList.toggle("active", b.dataset.ptab === this.tab),
    );
    const box = $("projectList");
    box.innerHTML = `<p class="muted">Wczytuję…</p>`;
    try {
      if (this.tab === "mine") await this.renderMine(box);
      else await this.renderGallery(box);
    } catch (e) {
      box.innerHTML = `<p class="muted">⚠ ${esc((e as Error).message)}</p>`;
    }
  }

  private async renderMine(box: HTMLElement) {
    if (!cloud.currentUser()) {
      box.innerHTML = `<p class="muted">Zaloguj się przez Google, żeby mieć własne projekty w chmurze i wysyłać je do robota.</p>`;
      return;
    }
    await this.flush();
    const list = await cloud.listProjects();
    const cur = this.ed.current().id;
    box.innerHTML = "";
    if (!list.length) box.innerHTML = `<p class="muted">Nie masz jeszcze projektów.</p>`;
    for (const p of list) {
      const row = document.createElement("div");
      row.className = "prow" + (p.id === cur ? " current" : "");
      const isActive = p.id === this.active;
      row.innerHTML = `
        <div class="pinfo">
          <b>${esc(p.title || "(bez nazwy)")}</b>
          ${isActive ? `<span class="badge active">⭐ aktywny w robocie</span>` : ""}
          ${p.publishedAs ? `<span class="badge">🌍 opublikowany</span>` : ""}
          ${p.id === cur ? `<span class="badge">✏ otwarty</span>` : ""}
          <small>${when(p.updatedAt)}</small>
        </div>
        <div class="pactions">
          ${p.id === cur ? "" : `<button data-a="open">Otwórz</button>`}
          ${isActive ? "" : `<button data-a="active" title="Robot pobierze ten projekt">⭐ Ustaw aktywny</button>`}
          <button data-a="delete" class="danger" title="Usuń">🗑</button>
        </div>`;
      row.querySelector('[data-a="open"]')?.addEventListener("click", async () => {
        await this.flush();
        const d = await cloud.loadProject(p.id);
        if (!d) return;
        this.ed.open(d.title, d.data, p.id);
        this.lastSaved = this.snapshot();
        this.status("saved");
        $<HTMLDialogElement>("projectsDialog").close();
      });
      row.querySelector('[data-a="active"]')?.addEventListener("click", async () => {
        await this.makeActive(p.id);
        this.renderList();
      });
      row.querySelector('[data-a="delete"]')?.addEventListener("click", async () => {
        if (!confirm(`Usunąć projekt „${p.title}”? Tego nie da się cofnąć.`)) return;
        if (p.publishedAs) await cloud.unpublish(p.publishedAs).catch(() => {});
        await cloud.deleteProject(p.id);
        if (p.id === this.active) await this.makeActive(null);
        if (p.id === cur) this.ed.setId(undefined), this.status("local");
        this.renderList();
      });
      box.append(row);
    }
  }

  private async renderGallery(box: HTMLElement) {
    const list = await cloud.listGallery();
    const me = cloud.currentUser()?.uid;
    box.innerHTML = list.length ? "" : `<p class="muted">Galeria jest pusta – opublikuj pierwszy projekt!</p>`;
    for (const g of list) {
      const row = document.createElement("div");
      row.className = "prow";
      row.innerHTML = `
        <div class="pinfo">
          <b>${esc(g.title)}</b> <small>· ${esc(g.authorName || "anonim")} · ${when(g.publishedAt)}</small>
          ${g.description ? `<p>${esc(g.description)}</p>` : ""}
        </div>
        <div class="pactions">
          <button data-a="copy">📥 Kopiuj do moich</button>
          ${g.owner === me ? `<button data-a="unpublish" class="danger" title="Usuń z galerii">✕</button>` : ""}
        </div>`;
      row.querySelector('[data-a="copy"]')!.addEventListener("click", () => this.copy(g));
      row.querySelector('[data-a="unpublish"]')?.addEventListener("click", async () => {
        if (!confirm(`Usunąć „${g.title}” z galerii? Twój projekt zostaje.`)) return;
        const mine = (await cloud.listProjects()).find((p) => p.publishedAs === g.id);
        await cloud.unpublish(g.id, mine?.id);
        this.renderList();
      });
      box.append(row);
    }
  }

  private async copy(g: cloud.GalleryItem) {
    const d = await cloud.loadGallery(g.id);
    if (!d) return;
    await this.flush();
    if (cloud.currentUser()) {
      const id = await cloud.createProject(d.title, d.data, "", g.id);
      this.ed.open(d.title, d.data, id);
      this.lastSaved = "";
      this.changed(); // stores the compiled program
    } else {
      if (!confirm("Nie jesteś zalogowany – kopia zastąpi projekt w tej przeglądarce. Kontynuować?")) return;
      this.ed.open(d.title, d.data, undefined);
    }
    $<HTMLDialogElement>("projectsDialog").close();
  }

  signedIn() {
    return !!cloud.currentUser();
  }

  /** Opens data as a new project (in the cloud when signed in). */
  async openNew(title: string, data: ProjectData) {
    await this.flush();
    if (!cloud.currentUser()) return this.ed.open(title, data, undefined);
    try {
      const id = await cloud.createProject(title, data);
      this.ed.open(title, data, id);
      this.lastSaved = "";
      this.changed();
    } catch (e) {
      alert("Nie udało się utworzyć projektu: " + (e as Error).message);
    }
  }

  private async newProject() {
    await this.flush();
    const title = prompt("Nazwa nowego projektu:", "Mój projekt");
    if (!title) return;
    const data: ProjectData = { blocks: {}, panel: { cols: 12, rows: 7, widgets: [] }, settings: this.ed.current().data.settings };
    $<HTMLDialogElement>("projectsDialog").close();
    await this.openNew(title, data);
  }

  private async publishCurrent() {
    const c = this.ed.current();
    if (!c.id) return;
    const description = prompt(
      `Opublikować „${c.title}” w galerii? Każdy będzie mógł go skopiować (Twoje imię będzie widoczne).\n\nKrótki opis:`,
      "",
    );
    if (description === null) return;
    await this.flush();
    await cloud.publish(c.id, c.title, description, c.data);
    this.tab = "gallery";
    this.renderList();
  }

  private async makeActive(id: string | null) {
    await cloud.setActive(id);
    this.active = id;
  }
}
