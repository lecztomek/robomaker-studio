// Account button, cloud autosave and the "Projekty" dialog (My projects / Gallery).
import * as cloud from "./cloud.ts";
import type { ProjectData } from "./cloud.ts";
import { EMPTY_PANEL } from "../panel/model.ts";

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
  private tab: "mine" | "gallery" = "mine";
  private revision = 0; // version of the open cloud project
  private edited = false; // edited since that version (autosave does not make versions)
  private devices: cloud.Device[] = []; // robots of the account, for the Robot tab
  private chosenDevice = ""; // robot picked in the Robot tab (several robots)
  private openRobots: () => void = () => {};

  constructor(ed: Editor) {
    this.ed = ed;
    $("account").addEventListener("click", () => this.accountClick());
    $("projectsBtn").addEventListener("click", () => this.openDialog());
    const openRobots = () => {
      $<HTMLDialogElement>("robotsDialog").showModal();
      loadFlasher();
      this.renderRobotsDialog();
    };
    $("robotsBtn").addEventListener("click", openRobots);
    this.openRobots = openRobots;
    // Side tabs: simulator | robot.
    document.querySelectorAll<HTMLButtonElement>(".sidetabs button").forEach((b) =>
      b.addEventListener("click", () => {
        document.querySelectorAll(".sidetabs button").forEach((x) => x.classList.toggle("active", x === b));
        $("simPane").hidden = b.dataset.side !== "sim";
        $("robotPane").hidden = b.dataset.side !== "robot";
        if (b.dataset.side === "robot") this.refreshDevices();
      }),
    );
    // Robot tab: refreshed while the page is visible.
    window.setInterval(() => document.visibilityState === "visible" && this.refreshDevices(), 30_000);
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && this.refreshDevices());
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
    this.refreshDevices();
    if (!signedIn) {
      this.ed.setId(undefined);
      this.status("local");
      return;
    }
    try {
      const cur = this.ed.current();
      if (cur.id) {
        const p = await cloud.loadProject(cur.id).catch(() => null);
        if (p) {
          this.revision = p.revision;
          this.edited = p.changed;
          this.lastSaved = this.snapshot();
          this.status("saved");
          return;
        }
      }
      // Local project → first upload to the account.
      const id = await cloud.createProject(cur.title, cur.data, this.ed.program());
      this.revision = 1;
      this.edited = false;
      this.ed.setId(id);
      this.lastSaved = this.snapshot();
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
      this.edited = true;
      this.status("saved");
    } catch (e) {
      this.status("error", (e as Error).message);
    }
  }

  private status(s: "local" | "saving" | "saved" | "error", detail = "") {
    const el = $("cloudStatus");
    el.className = "cloud-status " + s;
    this.renderRobotPane();
    el.textContent = { local: "💾 w przeglądarce", saving: "☁ zapisuję…", saved: `☁ zapisano · wersja ${this.revision}${this.edited ? " + zmiany" : ""}`, error: "⚠ błąd zapisu" }[s];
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
    const [list, devices] = await Promise.all([cloud.listProjects(), cloud.listDevices()]);
    const cur = this.ed.current().id;
    box.innerHTML = "";
    if (!list.length) box.innerHTML = `<p class="muted">Nie masz jeszcze projektów.</p>`;
    for (const p of list) {
      const row = document.createElement("div");
      row.className = "prow" + (p.id === cur ? " current" : "");
      const onRobots = devices
        .filter((d) => d.deployedProject === p.id)
        .map((d) => `<span class="badge active">🤖 ${esc(d.name)} · wersja ${d.deployedRevision}</span>`)
        .join("");
      row.innerHTML = `
        <div class="pinfo">
          <b>${esc(p.title || "(bez nazwy)")}</b>
          ${onRobots}
          ${p.publishedAs ? `<span class="badge">🌍 opublikowany</span>` : ""}
          ${p.id === cur ? `<span class="badge">✏ otwarty</span>` : ""}
          <small>wersja ${p.revision}${p.changed ? " + zmiany" : ""} · ${when(p.updatedAt)}</small>
        </div>
        <div class="pactions">
          ${p.id === cur ? "" : `<button data-a="open">Otwórz</button>`}
          <button data-a="delete" class="danger" title="Usuń">🗑</button>
        </div>`;
      row.querySelector('[data-a="open"]')?.addEventListener("click", async () => {
        await this.flush();
        const d = await cloud.loadProject(p.id);
        if (!d) return;
        this.ed.open(d.title, d.data, p.id);
        this.revision = d.revision;
        this.edited = d.changed;
        this.lastSaved = this.snapshot();
        this.status("saved");
        $<HTMLDialogElement>("projectsDialog").close();
      });
      row.querySelector('[data-a="delete"]')?.addEventListener("click", async () => {
        if (!confirm(`Usunąć projekt „${p.title}”? Tego nie da się cofnąć.`)) return;
        if (p.publishedAs) await cloud.unpublish(p.publishedAs).catch(() => {});
        await cloud.deleteProject(p.id);
        if (p.id === cur) this.ed.setId(undefined), this.status("local");
        this.renderList();
      });
      box.append(row);
    }
  }

  // -------------------------------------------------------------- deploy ---

  private async deployClick() {
    if (!cloud.currentUser()) return alert("Zaloguj się przez Google, żeby wgrywać projekty na robota.");
    const program = this.ed.program();
    if (!program) return alert("Program ma błędy – popraw je (zobacz symulator), zanim wgrasz go na robota.");
    let devices: cloud.Device[];
    try {
      await this.flush();
      devices = await cloud.listDevices();
    } catch (e) {
      return alert((e as Error).message);
    }
    if (!devices.length) {
      alert("Nie masz jeszcze połączonego robota. Połącz go w „🤖 Roboty”.");
      $<HTMLDialogElement>("robotsDialog").showModal();
      loadFlasher();
      return this.renderRobotsDialog();
    }
    const c = this.ed.current();
    const dlg = $<HTMLDialogElement>("deployDialog");
    $("deployWhat").textContent = `„${c.title}” · ${this.edited ? `nowa wersja ${this.revision + 1} (z Twoimi zmianami)` : `wersja ${this.revision}`}`;
    const box = $("deployList");
    box.innerHTML = "";
    for (const d of devices) {
      const row = document.createElement("label");
      row.className = "prow";
      row.innerHTML = `<input type="checkbox" value="${esc(d.id)}" ${devices.length === 1 ? "checked" : ""}>
        <div class="pinfo"><b>🤖 ${esc(d.name)}</b><small>teraz: ${d.deployedProject ? `${esc(d.deployedTitle)} · wersja ${d.deployedRevision}` : "nic"}</small></div>`;
      box.append(row);
    }
    $("deployGo").onclick = async (ev) => {
      ev.preventDefault();
      const ids = [...box.querySelectorAll<HTMLInputElement>("input:checked")].map((i) => i.value);
      if (!ids.length) return;
      try {
        await this.makeRevision();
      } catch (e) {
        return alert("Nie udało się zapisać wersji: " + (e as Error).message);
      }
      const d: cloud.Deployment = {
        projectId: c.id!,
        title: c.title,
        revision: this.revision,
        program: this.ed.program(),
        panel: c.data.panel,
        settings: c.data.settings,
      };
      try {
        await Promise.all(ids.map((id) => cloud.deploy(id, d)));
        dlg.close();
        // Watch the robot pick it up (it polls every ~20 s).
        for (const t of [10, 25, 40, 60, 90]) window.setTimeout(() => this.refreshDevices(), t * 1000);
        this.refreshDevices();
        alert(`Wysłane! Robot pobierze „${c.title}” (wersja ${this.revision}) w ciągu ~20 sekund, jeśli jest online.`);
      } catch (e) {
        alert("Nie udało się wysłać: " + (e as Error).message);
      }
    };
    dlg.showModal();
  }

  /** Edited since the last version → the saved state becomes version N+1. */
  private async makeRevision() {
    const id = this.ed.current().id;
    await this.flush();
    if (!id || !this.edited) return;
    await cloud.newRevision(id);
    this.revision++;
    this.edited = false;
    this.status("saved");
  }

  private async refreshDevices() {
    if (!cloud.currentUser()) this.devices = [];
    else
      try {
        this.devices = await cloud.listDevices();
      } catch {
        /* keep the last known state */
      }
    this.renderRobotPane();
  }

  /** The robot shown in the Robot tab: the chosen one, else the one running this project, else the first. */
  private paneDevice(): cloud.Device | undefined {
    const id = this.ed.current().id;
    return (
      this.devices.find((d) => d.id === this.chosenDevice) ??
      this.devices.find((d) => id && d.loadedProject === id) ??
      this.devices.find((d) => id && d.deployedProject === id) ??
      this.devices[0]
    );
  }

  private renderRobotPane() {
    const pane = $("robotPane");
    const dot = $("robotTabDot");
    const d = this.paneDevice();
    const id = this.ed.current().id;
    dot.className = "tabdot" + (d && isOnline(d) ? " on" : "");
    if (!cloud.currentUser()) {
      pane.innerHTML = `<p class="muted">Zaloguj się przez Google, żeby połączyć robota i wgrywać na niego projekty.</p>`;
      return;
    }
    if (!d) {
      pane.innerHTML = `<p class="muted">Nie masz jeszcze połączonego robota.</p><button class="wide" data-a="robots">🔗 Połącz robota</button>`;
      pane.querySelector('[data-a="robots"]')!.addEventListener("click", () => this.openRobots());
      return;
    }
    const online = isOnline(d);
    // This project on the robot?
    let state: string;
    let cls = "";
    if (id && d.loadedProject === id && d.loadedRevision === this.revision && this.edited) {
      state = `ma wersję ${this.revision} – Twoje nowsze zmiany nie są jeszcze wgrane`;
      cls = "warn";
    } else if (id && d.loadedProject === id && d.loadedRevision === this.revision) {
      state = `✓ ma aktualną wersję (${this.revision})`;
      cls = "ok";
    } else if (id && d.deployedProject === id && d.deployedRevision !== d.loadedRevision || (id && d.deployedProject === id && d.loadedProject !== id)) {
      state = `⏳ pobiera wersję ${d.deployedRevision}…${online ? "" : " (gdy będzie online)"}`;
      cls = "warn";
    } else if (id && d.loadedProject === id) {
      state = `ma starszą wersję ${d.loadedRevision} – w projekcie jest ${this.revision}`;
      cls = "warn";
    } else state = d.loadedProject ? "ma wgrany inny projekt" : "nie ma programu";
    const onRobot = d.loadedProject
      ? `${d.loadedProject === d.deployedProject && d.deployedTitle ? esc(d.deployedTitle) : "projekt"} · wersja ${d.loadedRevision}`
      : "—";
    const ip = d.localIp && d.localIp !== "0.0.0.0" ? d.localIp : "";
    const link = (path: string, label: string) =>
      ip ? `<a class="linkbtn" href="http://${ip}${path}" target="_blank" rel="noopener">${label}</a>` : "";
    const choose =
      this.devices.length > 1
        ? `<select data-a="choose">${this.devices.map((x) => `<option value="${esc(x.id)}" ${x.id === d.id ? "selected" : ""}>🤖 ${esc(x.name)}</option>`).join("")}</select>`
        : `<h2>🤖 ${esc(d.name)}</h2>`;
    pane.innerHTML = `
      ${choose}
      <div class="rstate ${online ? "on" : ""}"><b>${online ? "● Online" : "○ Offline"}</b>
        <small>${online ? "połączony z chmurą" : d.lastSeen ? "ostatnio " + when(d.lastSeen) : "jeszcze się nie zgłosił"}</small></div>
      <h3>Na robocie</h3>
      <p class="onrobot">${onRobot}</p>
      <p class="pstate ${cls}">${id ? `Ten projekt: ${state}` : "Zapisz projekt (zaloguj się), żeby go wgrać."}</p>
      <button class="wide deploy2" data-a="deploy">📤 ${this.edited ? `Wgraj zmiany (wersja ${this.revision + 1})` : `Wgraj wersję ${this.revision}`} na robota</button>
      <h3>Sterowanie</h3>
      <button class="wide" data-a="panel">🎛 Panel na telefonie (kod QR)</button>
      ${link("/panel", "🖥 Otwórz panel tutaj")}
      ${link("/diag", "🔧 Czujniki i test")}
      ${link("/", "🌐 Strona robota")}
      ${ip ? `<p class="muted small">Linki działają, gdy komputer jest w tej samej sieci WiFi co robot (${esc(ip)}).</p>` : `<p class="muted small">Adres robota pojawi się, gdy robot połączy się z WiFi.</p>`}
      <h3>Oprogramowanie ESP</h3>
      <p class="small">${d.fw ? esc(d.fw) : "?"} <span id="fwBadge"></span></p>
      <button class="wide" data-a="robots">⚙ Wszystkie roboty, parowanie, aktualizacja</button>`;
    const q = <T extends Element>(s: string) => pane.querySelector<T>(s);
    q<HTMLSelectElement>('[data-a="choose"]')?.addEventListener("change", (e) => {
      this.chosenDevice = (e.target as HTMLSelectElement).value;
      this.renderRobotPane();
    });
    q('[data-a="deploy"]')!.addEventListener("click", () => this.deployClick());
    q('[data-a="panel"]')!.addEventListener("click", () => showPanelLink(d, online));
    q('[data-a="robots"]')!.addEventListener("click", () => this.openRobots());
    latestFirmware().then((latest) => {
      const b = pane.querySelector("#fwBadge");
      if (b && latest && d.fw && !latest.endsWith("dev"))
        b.innerHTML = d.fw === latest ? `<span class="badge active">✓ najnowsze</span>` : `<span class="badge">dostępne ${esc(latest)}</span>`;
    });
  }

  private async renderRobotsDialog() {
    const box = $("robotList");
    box.innerHTML = `<p class="muted">Wczytuję…</p>`;
    try {
      await this.renderRobots(box);
    } catch (e) {
      box.innerHTML = `<p class="muted">⚠ ${esc((e as Error).message)}</p>`;
    }
  }

  private async renderRobots(box: HTMLElement) {
    if (!cloud.currentUser()) {
      box.innerHTML = `<p class="muted">Zaloguj się przez Google, żeby połączyć robota z kontem.</p>`;
      return;
    }
    const list = await cloud.listDevices();
    box.innerHTML = `
      <form class="pair">
        <b>Połącz robota</b>
        <p class="muted">Przepisz kod ze strony robota (<i>robomaker.local</i> albo jego WiFi <i>RoboMaker-…</i>)
          lub z jego panelu (👥). Jeśli robota używa już ktoś inny, dołączysz do niego – kilka osób może mieć ten sam robot.</p>
        <input name="code" placeholder="Kod, np. ABC-123" maxlength="7" autocomplete="off" required>
        <input name="name" placeholder="Nazwa robota" value="Mój robot" required>
        <button>🔗 Połącz</button>
        <span class="perr"></span>
      </form>`;
    const form = box.querySelector("form")!;
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const f = new FormData(form);
      const err = form.querySelector(".perr")!;
      const code = cloud.normalizeCode(String(f.get("code")));
      if (!code) return void (err.textContent = "Kod ma 6 znaków, np. ABC-123.");
      err.textContent = "Łączę…";
      try {
        const r = await cloud.claimDevice(code, String(f.get("name")).trim() || "Robot");
        if (r.joined) alert("Dołączono do robota, którego używa już ktoś inny. Możesz na niego wgrywać i sterować nim.");
        this.renderRobotsDialog();
      } catch (e) {
        err.textContent = (e as Error).message;
      }
    });
    if (!list.length) box.insertAdjacentHTML("beforeend", `<p class="muted">Nie masz jeszcze połączonych robotów.</p>`);
    const [projectList, latestFw] = await Promise.all([cloud.listProjects(), latestFirmware()]);
    const projects = new Map(projectList.map((p) => [p.id, p]));
    for (const d of list) {
      const online = isOnline(d);
      const row = document.createElement("div");
      row.className = "prow";
      row.innerHTML = `
        <div class="pinfo">
          <b>🤖 ${esc(d.name)}</b>
          <span class="badge big ${online ? "online" : ""}">${online ? "● online" : "○ offline"}</span>
          <small>${d.lastSeen ? "widziany " + when(d.lastSeen) : "jeszcze się nie zgłosił"}</small>
          ${d.mine ? (d.people > 1 ? `<span class="badge">👥 ${d.people} osoby</span>` : "") : `<span class="badge">👥 współdzielony</span>`}
          <p>${programLine(d, projects)}</p>
          ${firmwareLine(d, latestFw)}
        </div>
        <div class="pactions">
          <button data-a="panel" title="Otwórz panel sterowania na telefonie">🎛 Panel na telefonie</button>
          <button data-a="rename">✏ Nazwa</button>
          ${d.mine
            ? `<button data-a="unpair" class="danger" title="Odłącz od konta – dla wszystkich">Odłącz</button>`
            : `<button data-a="unpair" class="danger" title="Przestań używać tego robota">Opuść</button>`}
        </div>`;
      row.querySelector('[data-a="panel"]')!.addEventListener("click", () => showPanelLink(d, !!online));
      row.querySelector('[data-a="rename"]')!.addEventListener("click", async () => {
        const name = prompt("Nowa nazwa robota:", d.name);
        if (!name) return;
        await cloud.renameDevice(d.id, name);
        this.renderRobotsDialog();
      });
      row.querySelector('[data-a="unpair"]')!.addEventListener("click", async () => {
        const q = d.mine
          ? `Odłączyć „${d.name}”? ${d.people > 1 ? "Przestanie go widzieć też " + (d.people - 1) + " inna osoba/osoby. " : ""}Robot będzie można połączyć ponownie kodem.`
          : `Przestać używać „${d.name}”? Wrócisz, wpisując jego kod.`;
        if (!confirm(q)) return;
        await cloud.unpairDevice(d.id, d.mine);
        this.renderRobotsDialog();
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
          <b>${esc(g.title)}</b> <small>· ${esc(g.authorName || "anonim")} · wersja ${g.revision} · ${when(g.publishedAt)}</small>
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
      this.revision = 1;
      this.edited = false;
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
      this.revision = 1;
      this.edited = false;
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
    const data: ProjectData = { blocks: {}, panel: structuredClone(EMPTY_PANEL), settings: {} }; // default calibration: each project keeps its own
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
    await this.makeRevision();
    await cloud.publish(c.id, c.title, description, c.data);
    this.tab = "gallery";
    this.renderList();
  }

}

/** What the robot runs: deployed version, whether it already loaded it, and whether the project is newer. */
const isOnline = (d: cloud.Device) => !!d.lastSeen && Date.now() - d.lastSeen.getTime() < 6 * 60_000;

/** Version of the firmware the flasher on this site installs, e.g. "0.1.0+ea47fbd". */
async function latestFirmware(): Promise<string> {
  try {
    const m = await (await fetch("./firmware/manifest.json", { cache: "no-cache" })).json();
    return String(m.version ?? "");
  } catch {
    return "";
  }
}

function firmwareLine(d: cloud.Device, latest: string): string {
  if (!d.fw) return "";
  const old = latest && !latest.endsWith("dev") && d.fw !== latest;
  return `<p class="muted">Oprogramowanie ESP: ${esc(d.fw)}${old ? ` <span class="badge">dostępne nowsze: ${esc(latest)} – wgraj je niżej</span>` : latest ? ` <span class="badge active">✓ najnowsze</span>` : ""}</p>`;
}

function programLine(d: cloud.Device, projects: Map<string, cloud.CloudProject>): string {
  if (!d.deployedProject) return "Program: — otwórz projekt i w zakładce „🤖 Robot” kliknij „📤 Wgraj”";
  const p = projects.get(d.deployedProject);
  let line = `Program: <b>${esc(d.deployedTitle || p?.title || "?")}</b> · wersja ${d.deployedRevision}`;
  line +=
    d.loadedProject === d.deployedProject && d.loadedRevision === d.deployedRevision
      ? ` <span class="badge active">✓ robot ma tę wersję</span>`
      : ` <span class="badge">⏳ robot pobierze ją, gdy będzie online</span>`;
  if (p && d.deployedRevision !== null && (p.revision > d.deployedRevision || p.changed))
    line += ` <span class="badge">w projekcie są nowsze zmiany</span>`;
  return line;
}

let flasherLoaded = false;
/** Loads the browser flasher (Web Serial) on first use; firmware files come from CI (./firmware/). */
function loadFlasher() {
  if (flasherLoaded) return;
  flasherLoaded = true;
  // Fresh manifest every time (GitHub Pages lets browsers cache it for 10 min); it points at
  // the .bin files with ?v=<build>, so a new build is never flashed from an old cache.
  const manifest = `./firmware/manifest.json?t=${Date.now()}`;
  document.querySelector("esp-web-install-button")?.setAttribute("manifest", manifest);
  import("esp-web-tools").catch(() => {});
  fetch(manifest)
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((m: { version?: string }) => ($("fwVersion").textContent = `Wersja oprogramowania: ${m.version ?? "?"}`))
    .catch(() => ($("fwVersion").textContent = "Plik z oprogramowaniem jest dostępny tylko na stronie (GitHub Pages)."));
}

/** QR codes to open the robot's panel on a phone (docs/device-panel.md). */
export async function showPanelLink(d: cloud.Device, online: boolean) {
  const { default: qrcode } = await import("qrcode-generator");
  const qr = (text: string) => {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  };
  const home = d.localIp && d.localIp !== "0.0.0.0" ? `http://${d.localIp}/panel` : "";
  const ap = d.apName || "RoboMaker-…";
  const apUrl = "http://192.168.4.1/panel";
  $("panelLinkTitle").textContent = `🎛 Panel robota „${d.name}”`;
  $("panelLinkBody").innerHTML = `
    <div class="qrgrid">
      <section>
        <h3>🏠 W domowym WiFi</h3>
        ${
          home
            ? `<div class="qr">${qr(home)}</div>
               <p>Zeskanuj aparatem telefonu (telefon w tym samym WiFi co robot) albo wpisz:<br>
               <a href="${esc(home)}" target="_blank" rel="noopener"><b>${esc(home)}</b></a><br>
               <small>albo <a href="http://robomaker.local/panel" target="_blank" rel="noopener">robomaker.local/panel</a> (iPhone, komputer)</small></p>
               ${online ? "" : `<p class="muted">⚠ Robot jest teraz offline – adres może być nieaktualny.</p>`}`
            : `<p class="muted">Robot jeszcze nie podał swojego adresu – włącz go i połącz z WiFi.<br>
               Spróbuj też <a href="http://robomaker.local/panel" target="_blank" rel="noopener">robomaker.local/panel</a>.</p>`
        }
      </section>
      <section>
        <h3>🌳 Bez internetu – WiFi robota</h3>
        <ol>
          <li>Połącz telefon z siecią <b>${esc(ap)}</b>${
            d.apName ? ` – zeskanuj:<div class="qr small">${qr(`WIFI:T:nopass;S:${d.apName.replace(/([\\;,:"])/g, "\\$1")};;`)}</div>` : "."
          }</li>
          <li>Otwórz panel:<div class="qr small">${qr(apUrl)}</div><b>${apUrl}</b></li>
        </ol>
        <p class="muted">iPhone może pokazać okienko „Zaloguj się do sieci” ze stroną robota – stuknij tam „🎛 Panel sterowania”.
        Sieć robota włącza się sama, gdy robot nie znajdzie domowego WiFi (np. w ogrodzie).</p>
      </section>
    </div>`;
  $<HTMLDialogElement>("panelLinkDialog").showModal();
}
