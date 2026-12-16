"use strict";
// =====================================================================
// Zapisane materiały – nazwane zestawy stron podręcznika, np. „Angielski Unit 3”
// albo „Historia – Filip – starożytna Grecja”.
// Materiał z nazwą zapisuje się sam po każdej zmianie listy stron (dodanie, usunięcie,
// kolejność, obrót, odczyt przez AI) i ustawień: przedmiot, klasa, język sprawdzianu.
// Biblioteka ma zakładkę „Materiały”, a karta „Materiał” – pasek z nazwą i ostatnimi materiałami.
// =====================================================================
const MAT_KEYS = ["subject", "grade", "lang", "instrPl"];
const mats = { list: [], loaded: false, tab: "tests", dlg: null, deleted: new Set() };
state.material = null; // { id, name, createdAt }
let matTimer = 0;
let matSaving = Promise.resolve();
let matSig = "";

const matSignature = () =>
  JSON.stringify([state.material && state.material.name, state.pages.map((p) => p.hash + (p.analysis ? "+" : "")), MAT_KEYS.map((k) => state.settings[k] ?? "")]);

/** Nazwa materiału, z którego powstał sprawdzian (aktualna – także po zmianie nazwy). */
function matNameOf(x) {
  const m = x && x.materialId && mats.list.find((y) => y.id === x.materialId);
  return (m && m.name) || (x && x.material) || "";
}

async function refreshMats() {
  try {
    mats.list = ((await window.api.matsList()) || []).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  } catch (e) {
    console.error("materiały", e);
  }
  mats.loaded = true;
}

/** Stan materiału w tej chwili (synchronicznie – zanim lista stron zdąży się zmienić). */
function matSnapshot() {
  const m = state.material;
  if (!m) return null;
  return {
    m: { ...m },
    sig: matSignature(),
    pages: state.pages.slice(),
    settings: { subject: state.settings.subject || "", grade: state.settings.grade || "", lang: state.settings.lang === "en" ? "en" : "pl", instrPl: Boolean(state.settings.instrPl) },
  };
}

async function matWrite(snap) {
  if (!snap || mats.deleted.has(snap.m.id)) return;
  const { m, pages, settings } = snap;
  const withImg = pages.filter((p) => p.url);
  for (const h of await window.api.pageImgMissing(withImg.map((p) => p.hash))) {
    const p = withImg.find((x) => x.hash === h);
    await window.api.pageImgPut(h, p.url.slice(p.url.indexOf(",") + 1));
  }
  const out = pages.map(({ id, hash, baseHash, rot, name, width, height, analysis }) => ({ id, hash, baseHash, rot, name, width, height, analysis: analysis || null }));
  const topics = [...new Set(out.map((p) => p.analysis && p.analysis.title).filter(Boolean))].slice(0, 8);
  const meta = {
    id: m.id,
    name: m.name,
    subject: settings.subject,
    grade: settings.grade,
    lang: settings.lang,
    n: out.length,
    read: out.filter((p) => p.analysis).length,
    topics,
    createdAt: m.createdAt,
    updatedAt: new Date().toISOString(),
    pageHashes: out.map((p) => p.hash),
    search: [m.name, settings.subject, settings.grade, ...topics].join(" ").toLowerCase().slice(0, 2000),
  };
  if (mats.deleted.has(m.id)) return;
  await window.api.matsSave(meta, JSON.stringify({ version: 1, name: m.name, settings, pages: out }));
  mats.list = [meta, ...mats.list.filter((x) => x.id !== meta.id)];
  if (state.material && state.material.id === m.id) matSig = snap.sig;
}

function matQueue(snap) {
  matSaving = matSaving
    .then(() => matWrite(snap))
    .catch((e) => {
      console.error("materiał", e);
      toast("Nie udało się zapisać materiału.", true);
    });
  return matSaving;
}

/** Po każdej zmianie stron lub ustawień: zapis z małym opóźnieniem (gdy materiał ma nazwę). */
function matChanged() {
  if (state.material && matSignature() !== matSig) {
    clearTimeout(matTimer);
    matTimer = setTimeout(() => {
      matTimer = 0;
      matQueue(matSnapshot()).then(renderMatBar);
    }, 900);
  }
  renderMatBar();
}

/** Zapisuje od razu zaległe zmiany (np. przed otwarciem innego materiału). */
async function flushMaterial() {
  if (matTimer) {
    clearTimeout(matTimer);
    matTimer = 0;
    matQueue(matSnapshot());
  }
  await matSaving;
}

/** Strony otwartego sprawdzianu zostają dostępne dla jego zapisu w bibliotece, gdy lista stron się zmienia. */
function keepTestPages() {
  const hs = new Set((state.test && state.test.pageHashes) || []);
  for (const p of state.pages) if (hs.has(p.hash) && p.url) virtualPages.set(p.hash, p);
}

async function replacePages(pages) {
  await flushMaterial();
  if (typeof flushLibrary === "function") await flushLibrary();
  keepTestPages();
  // strony, które znikają z listy, nie muszą już być czytane przez AI
  for (const p of state.pages) if (!pages.some((x) => x.hash === p.hash) && (p.status === "queued" || p.status === "reading")) window.api.libraryRemove(p.hash);
  state.pages = pages;
}

function suggestMatName() {
  const subj = (state.settings.subject || "").trim().replace(/^język\s+/i, "");
  const S = subj ? subj[0].toUpperCase() + subj.slice(1) : "";
  const withTitle = state.pages.find((p) => p.selected && p.analysis && p.analysis.title) || state.pages.find((p) => p.analysis && p.analysis.title);
  const topic = withTitle ? withTitle.analysis.title.replace(/^\d+\.?\s*/, "").trim().slice(0, 50) : "";
  return [S, topic].filter(Boolean).join(" – ");
}

async function createMaterial(name, msg) {
  clearTimeout(matTimer);
  matTimer = 0;
  state.material = { id: newId("m"), name, createdAt: new Date().toISOString() };
  matSig = "";
  renderMatBar();
  await matQueue(matSnapshot());
  renderMatBar();
  toast(msg || `Zapisano materiał „${name}”. Kolejne zmiany zapiszą się same.`, false, 6000);
}

/** Strony z listy, które nie należą ani do zapisanego materiału, ani do otwartego sprawdzianu. */
function loosePages() {
  if (state.material) return [];
  const testHashes = new Set((state.test && state.test.pageHashes) || []);
  return state.pages.filter((p) => !testHashes.has(p.hash));
}

/**
 * Nowy materiał – z Biblioteki albo z ekranu materiału, także gdy inny materiał jest otwarty
 * (ten zapisuje się sam). Niezapisane strony z listy przechodzą do nowego materiału – nic nie ginie.
 */
async function startNewMaterial(name) {
  if (state.generating) return toast("Poczekaj, aż AI skończy układać zadania.", true);
  const keep = loosePages();
  await replacePages(keep);
  state.material = null;
  matSig = "";
  renderThumbs();
  await createMaterial(name, keep.length ? `Nowy materiał „${name}” – ${keep.length} ${plural(keep.length, "strona", "strony", "stron")} z listy już w nim jest. Dodaj kolejne zdjęcia albo PDF.` : `Nowy materiał „${name}”. Dodaj zdjęcia stron albo PDF – zapiszą się same.`);
  showSetup("material");
  if (state.page === "test") $(".material-card").scrollIntoView({ block: "start" });
}
function newMaterial() {
  if (state.generating) return toast("Poczekaj, aż AI skończy układać zadania.", true);
  openMatDialog("new");
}

async function openMaterial(id) {
  if (state.generating) return toast("Poczekaj, aż AI skończy układać zadania.", true);
  if (state.material && state.material.id === id) return showSetup("material");
  const meta = mats.list.find((x) => x.id === id);
  // strony, które nie są zapisane ani w materiale, ani w otwartym sprawdzianie, zniknęłyby bez śladu
  const testHashes = new Set((state.test && state.test.pageHashes) || []);
  const loose = state.material ? 0 : state.pages.filter((p) => !testHashes.has(p.hash)).length;
  if (
    loose &&
    !(await window.api.confirm(
      `Zastąpić strony na liście stronami z „${meta ? meta.name : "materiału"}”?`,
      `${loose} ${plural(loose, "strona nie jest zapisana", "strony nie są zapisane", "stron nie jest zapisanych")} jako materiał i ${loose === 1 ? "zniknie" : "znikną"} z listy. Żeby ${loose === 1 ? "ją" : "je"} zachować, anuluj i kliknij „Zapisz materiał…”.`,
      "Zastąp"
    ))
  )
    return;
  let data;
  try {
    data = JSON.parse(await window.api.matsLoad(id));
    if (!data || !Array.isArray(data.pages)) throw new Error("zły format");
  } catch {
    return toast("Nie udało się wczytać materiału.", true);
  }
  const imgs = new Map((await window.api.pageImgGet(data.pages.map((p) => p.hash))).map((x) => [x.hash, x.url]));
  const pages = data.pages
    .filter((p) => imgs.get(p.hash))
    .map((p) => ({ ...p, url: imgs.get(p.hash), rot: p.rot || 0, baseHash: p.baseHash || p.hash, selected: true, status: p.analysis ? "done" : "new", tokens: 0, analysis: p.analysis || null }));
  const lost = data.pages.length - pages.length;
  await replacePages(pages);
  const st = data.settings || {};
  state.settings.lang = st.lang === "en" ? "en" : "pl";
  state.settings.instrPl = Boolean(st.instrPl);
  state.settings.subject = st.subject || "";
  state.settings.grade = st.grade || "";
  state.langPinned = langPagesSig(); // język zapisany w materiale – automatyka go nie zmienia
  bindSettingsValues();
  state.material = { id, name: data.name || (meta && meta.name) || "Materiał", createdAt: (meta && meta.createdAt) || new Date().toISOString() };
  matSig = matSignature();
  showSetup("material");
  queuePages(state.pages.filter((p) => !p.analysis));
  updateGenerateButton();
  toast(`Otwarto materiał „${state.material.name}”: ${pages.length} ${plural(pages.length, "strona", "strony", "stron")}.${lost ? ` Pominięto ${lost} bez zdjęcia.` : ""}`);
}

async function closeMaterial() {
  if (!state.material) return;
  const name = state.material.name;
  await flushMaterial();
  if (typeof flushLibrary === "function") await flushLibrary();
  keepTestPages();
  state.material = null;
  matSig = "";
  state.pages = [];
  renderThumbs();
  toast(`Materiał „${name}” jest zapisany – znajdziesz go w Bibliotece (Materiały).`);
}

async function renameMaterial(id, name) {
  if (state.material && state.material.id === id) {
    state.material.name = name;
    matChanged();
    await flushMaterial();
  } else {
    const meta = mats.list.find((x) => x.id === id);
    let data;
    try {
      data = JSON.parse(await window.api.matsLoad(id));
    } catch {}
    if (!meta || !data) return toast("Nie udało się zmienić nazwy materiału.", true);
    data.name = name;
    const m2 = { ...meta, name, search: [name, meta.subject, meta.grade, ...(meta.topics || [])].join(" ").toLowerCase().slice(0, 2000) };
    await window.api.matsSave(m2, JSON.stringify(data));
    mats.list = mats.list.map((x) => (x.id === id ? m2 : x));
  }
  if (state.page === "library") renderLibrary();
  renderMatBar();
  toast(`Nowa nazwa: „${name}”.`);
}

async function deleteMaterial(id) {
  const x = mats.list.find((y) => y.id === id);
  if (!x) return;
  if (!(await window.api.confirm(`Usunąć materiał „${x.name}”?`, "Zapisane sprawdziany i wyniki zostają. Tej operacji nie można cofnąć.", "Usuń"))) return;
  mats.deleted.add(id);
  if (state.material && state.material.id === id) {
    clearTimeout(matTimer);
    matTimer = 0;
    state.material = null; // strony zostają na liście – jako niezapisane
    matSig = "";
  }
  await matSaving;
  await window.api.matsDelete(id);
  mats.list = mats.list.filter((y) => y.id !== id);
  if (state.page === "library") renderLibrary();
  renderMatBar();
}

// ---------- okno: nazwa materiału ----------
function openMatDialog(mode, id) {
  const cur = mode === "rename" ? mats.list.find((x) => x.id === id) || (state.material && state.material.id === id ? state.material : null) : null;
  if (mode === "rename" && !cur) return;
  mats.dlg = { mode, id: mode === "rename" ? id : null };
  const n = state.pages.length;
  const loose = mode === "new" ? loosePages().length : 0;
  $("#mat-dlg-title").textContent = mode === "rename" ? "Zmień nazwę materiału" : mode === "new" ? "Nowy materiał" : "Zapisz materiał";
  $("#mat-dlg-info").textContent =
    mode === "rename"
      ? "Nazwa pomaga odnaleźć materiał w Bibliotece, np. „Angielski Unit 3” albo „Historia – Filip – starożytna Grecja”."
      : mode === "new"
        ? `Materiał to nazwany zestaw stron podręcznika, np. „Angielski Unit 3” albo „Historia – Filip – starożytna Grecja”. Po nadaniu nazwy dodasz zdjęcia stron lub PDF – zapiszą się same.${loose ? ` Niezapisane strony z listy (${loose}) trafią do tego materiału.` : ""}${state.material ? ` Materiał „${state.material.name}” jest zapisany – wrócisz do niego z Biblioteki.` : ""}`
        : `${n} ${plural(n, "strona", "strony", "stron")} z listy zapisze się pod tą nazwą razem z przedmiotem, klasą i językiem sprawdzianu. Później dodane, usunięte albo obrócone strony zapiszą się same.`;
  $("#mat-name").value = cur ? cur.name : mode === "new" ? (loose ? suggestMatName() : "") : suggestMatName();
  $("#mat-name").placeholder = "np. Angielski Unit 3";
  $("#mat-error").textContent = "";
  $("#btn-mat-ok").textContent = mode === "rename" ? "Zmień nazwę" : mode === "new" ? "Utwórz materiał" : "Zapisz";
  $("#modal-mat").classList.remove("hidden");
  setTimeout(() => {
    $("#mat-name").focus();
    $("#mat-name").select();
  }, 30);
}
function closeMatDialog() {
  $("#modal-mat").classList.add("hidden");
}
async function submitMatDialog() {
  const d = mats.dlg;
  if (!d) return;
  const name = $("#mat-name").value.replace(/\s+/g, " ").trim();
  if (!name) return ($("#mat-error").textContent = "Wpisz nazwę, np. „Angielski Unit 3”.");
  const dup = mats.list.find((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== d.id);
  if (dup) return ($("#mat-error").textContent = `Materiał „${dup.name}” już jest – wybierz inną nazwę.`);
  closeMatDialog();
  mats.dlg = null;
  if (d.mode === "rename") await renameMaterial(d.id, name);
  else if (d.mode === "new") await startNewMaterial(name);
  else await createMaterial(name);
}
$("#btn-mat-ok").addEventListener("click", submitMatDialog);
$("#btn-mat-cancel").addEventListener("click", closeMatDialog);
$("#mat-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") submitMatDialog();
  if (e.key === "Escape") closeMatDialog();
});
$("#modal-mat").addEventListener("mousedown", (e) => e.target === e.currentTarget && closeMatDialog());

// ---------- pasek w karcie „Materiał” ----------
function renderMatBar() {
  const el = $("#mat-bar");
  if (!el) return;
  const m = state.material;
  const more = mats.list.length
    ? `<button class="btn ghost" data-mat="list" title="Wszystkie zapisane materiały (Biblioteka)"><svg class="ico"><use href="#i-library"/></svg> Moje materiały <span class="count">${mats.list.length}</span></button>`
    : "";
  const newBtn = `<button class="btn ghost" data-mat="new" title="Nowy, pusty materiał – obecny zapisuje się sam"><svg class="ico"><use href="#i-plus"/></svg> Nowy materiał</button>`;
  if (m) {
    const busy = Boolean(matTimer) || matSignature() !== matSig;
    el.className = "mat-bar on";
    el.innerHTML = `<svg class="mat-ico"><use href="#i-bookmark"/></svg>
      <div class="mat-name"><b>${esc(m.name)}</b><small>${busy ? "zapisuję zmiany…" : "zmiany zapisują się same"}</small></div>
      <div class="mat-acts"><button class="icon-btn mat-edit" data-mat="rename" title="Zmień nazwę"><svg><use href="#i-pen"/></svg></button>
      <button class="btn ghost" data-mat="close" title="Zamknij ten materiał i zacznij od pustej listy stron"><svg class="ico"><use href="#i-x"/></svg> Zamknij</button>${newBtn}${more}</div>`;
  } else if (state.pages.length) {
    el.className = "mat-bar";
    el.innerHTML = `<svg class="mat-ico"><use href="#i-bookmark"/></svg>
      <div class="mat-name"><b>Niezapisany materiał</b><small>Nadaj mu nazwę (np. „Angielski Unit 3”), żeby łatwo wrócić do tych stron.</small></div>
      <div class="mat-acts"><button class="btn" data-mat="save"><svg class="ico"><use href="#i-save"/></svg> Zapisz materiał…</button>${more}</div>`;
  } else if (mats.list.length) {
    el.className = "mat-bar recent";
    el.innerHTML = `<span class="mat-lead">Zapisane materiały:</span>
      <div class="mat-recent">${mats.list
        .slice(0, 6)
        .map((x) => `<button class="mat-chip" data-mat="open" data-mid="${esc(x.id)}" title="${esc(x.name)} – ${x.n} ${plural(x.n, "strona", "strony", "stron")}${x.subject ? " · " + esc(x.subject) : ""}"><svg class="ico"><use href="#i-bookmark"/></svg><span>${esc(x.name)}</span></button>`)
        .join("")}</div>
      ${mats.list.length > 6 ? `<button class="btn ghost" data-mat="list">Wszystkie (${mats.list.length})</button>` : ""}${newBtn}`;
  } else {
    el.className = "mat-bar hidden";
    el.innerHTML = "";
  }
}

function openMaterials() {
  mats.tab = "mats";
  return openLibrary();
}

$("#mat-bar").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mat]");
  if (!b || state.generating) return;
  const a = b.dataset.mat;
  if (a === "save") return openMatDialog("save");
  if (a === "new") return newMaterial();
  if (a === "rename") return state.material && openMatDialog("rename", state.material.id);
  if (a === "close") return closeMaterial();
  if (a === "list") return openMaterials();
  if (a === "open") return openMaterial(b.dataset.mid);
});

// ---------- Biblioteka: zakładki „Sprawdziany” i „Materiały” ----------
const renderLibraryTests = renderLibrary;
renderLibrary = function () {
  document.querySelectorAll("#lib-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === mats.tab));
  $("#lib-n-tests").textContent = lib.list.length;
  $("#lib-n-mats").textContent = mats.list.length;
  $("#lib-new-label").textContent = mats.tab === "mats" ? "Nowy materiał" : "Nowy sprawdzian";
  if (mats.tab === "mats") return renderLibraryMats();
  $("#lib-q").placeholder = "Szukaj: tytuł, temat, przedmiot, materiał, treść pytań…";
  $("#btn-open").classList.remove("hidden");
  return renderLibraryTests();
};

function renderLibraryMats() {
  $("#lib-q").placeholder = "Szukaj: nazwa, przedmiot, temat stron…";
  $("#btn-open").classList.add("hidden");
  $("#lib-all-wrap").classList.add("hidden");
  const subjects = [...new Set(mats.list.map((x) => x.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pl"));
  if (lib.subject && !subjects.includes(lib.subject)) lib.subject = "";
  $("#lib-subject").innerHTML = `<option value="">Wszystkie przedmioty</option>${subjects.map((s) => `<option ${s === lib.subject ? "selected" : ""}>${esc(s)}</option>`).join("")}`;
  const words = lib.q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = mats.list.filter((x) => (!lib.subject || x.subject === lib.subject) && words.every((w) => (x.search || x.name.toLowerCase()).includes(w)));
  $("#lib-info").textContent = mats.list.length ? `${list.length} z ${mats.list.length} · nazwane zestawy stron podręcznika` : "Nazwane zestawy stron podręcznika, np. „Angielski Unit 3”";
  const used = new Map();
  for (const t of lib.list) if (t.materialId) used.set(t.materialId, (used.get(t.materialId) || 0) + 1);
  const cur = state.material && state.material.id;
  $("#lib-body").innerHTML = list.length
    ? `<div class="lib-grid">${list
        .map((x) => {
          const k = used.get(x.id) || 0;
          return `<div class="lib-card ${x.id === cur ? "current" : ""}" data-mid="${esc(x.id)}">
            <div class="lib-top"><b class="lib-title">${esc(x.name)}</b>${x.id === cur ? `<span class="tag active">otwarty</span>` : ""}</div>
            <div class="muted small">${[x.subject, x.grade, new Date(x.updatedAt).toLocaleDateString("pl-PL")].filter(Boolean).map(esc).join(" · ")}</div>
            <div class="lib-chips"><span class="badge"><svg><use href="#i-image"/></svg>${x.n} ${plural(x.n, "strona", "strony", "stron")}</span>${x.lang === "en" ? `<span class="badge quiz">po angielsku</span>` : ""}${x.read < x.n ? `<span class="badge retry">przeczytane ${x.read}/${x.n}</span>` : ""}</div>
            ${x.topics && x.topics.length ? `<div class="lib-topics">${x.topics.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
            <div class="lib-foot">
              <span class="muted small">${k ? `${k} ${plural(k, "sprawdzian", "sprawdziany", "sprawdzianów")}` : "jeszcze bez sprawdzianu"}</span>
              <span class="lib-actions"><button class="icon-btn edit" data-mact="rename" title="Zmień nazwę"><svg><use href="#i-pen"/></svg></button><button class="icon-btn" data-mact="delete" title="Usuń materiał"><svg><use href="#i-trash"/></svg></button><button class="btn primary" data-mact="open" title="Strony materiału i ustawienia – stąd utworzysz sprawdzian">Otwórz</button></span>
            </div>
            ${x.read ? `<div class="lib-quick"><span class="muted small">Z tego materiału:</span><button class="btn ghost small" data-mact="cards"><svg class="ico"><use href="#i-cards"/></svg> Fiszki</button><button class="btn ghost small" data-mact="plan"><svg class="ico"><use href="#i-calendar"/></svg> Plan nauki</button></div>` : ""}
          </div>`;
        })
        .join("")}</div>`
    : `<div class="hist-empty"><div class="empty-icon"><svg><use href="#i-bookmark"/></svg></div><b>${mats.list.length ? "Nic nie pasuje do wyszukiwania" : "Nie ma jeszcze zapisanych materiałów"}</b><span>${
        mats.list.length
          ? "Zmień wyszukiwane słowa albo przedmiot."
          : "Materiał to nazwany zestaw stron podręcznika, np. „Angielski Unit 3” albo „Historia – Filip – starożytna Grecja”. Z jednego materiału robisz wiele sprawdzianów, fiszki i plan nauki."
      }</span>${mats.list.length ? "" : `<button class="btn primary" data-mact="new"><svg class="ico"><use href="#i-plus"/></svg> Nowy materiał</button>`}</div>`;
}

$("#lib-tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (!b || b.dataset.tab === mats.tab) return;
  mats.tab = b.dataset.tab;
  renderLibrary();
  $("#lib-q").focus();
});
$("#lib-body").addEventListener("click", (e) => {
  const b = e.target.closest("[data-mact]");
  if (!b) return;
  if (b.dataset.mact === "setup") return showSetup("material");
  if (b.dataset.mact === "new") return newMaterial();
  const id = e.target.closest("[data-mid]")?.dataset.mid;
  if (!id) return;
  if (b.dataset.mact === "open") return openMaterial(id);
  if (b.dataset.mact === "cards" || b.dataset.mact === "plan") return learnFromMaterial(id, b.dataset.mact);
  if (b.dataset.mact === "rename") return openMatDialog("rename", id);
  if (b.dataset.mact === "delete") return deleteMaterial(id);
});

// ---------- powiązania z resztą programu ----------
// każda zmiana listy stron przechodzi przez renderThumbs()
const renderThumbsMat = renderThumbs;
renderThumbs = function () {
  renderThumbsMat();
  matChanged();
};
// przedmiot, klasa i język należą do materiału
const persistPrefsMat = persistPrefs;
persistPrefs = function () {
  persistPrefsMat();
  matChanged();
};
// otwarcie sprawdzianu (z Biblioteki albo z pliku) podmienia listę stron – materiał się odłącza
const loadProjectDataMat = loadProjectData;
loadProjectData = function (data) {
  if (state.material && data && data.test && Array.isArray(data.pages)) {
    if (matTimer) {
      clearTimeout(matTimer);
      matTimer = 0;
      matQueue(matSnapshot());
    }
    state.material = null;
    matSig = "";
  }
  return loadProjectDataMat(data);
};

/** Fiszki albo plan nauki z zapisanego materiału (bez otwierania go na ekranie „Sprawdzian”). */
function learnFromMaterial(id, kind) {
  planUi.source = "mat:" + id;
  planUi.tab = kind === "cards" ? "cards" : "plan";
  planUi.creating = true;
  planUi.editDeck = null;
  planUi.titleTouched = false;
  openLearn();
}

$("#btn-lib-new").addEventListener("click", async () => {
  if (mats.tab === "mats") return newMaterial();
  if (state.test && state.test.questions && state.test.questions.length) {
    await newTest();
    if (state.test) return; // rodzic anulował
  }
  showSetup("material");
});

const prevMenuExtraMat = onMenuExtra;
onMenuExtra = function (action, arg) {
  if (action === "materials") return openMaterials();
  if (action === "saveMaterial") {
    showSetup("material");
    if (state.material) return toast(`Materiał „${state.material.name}” zapisuje się sam.`);
    if (!state.pages.length) return toast("Najpierw dodaj zdjęcia stron podręcznika.", true);
    return openMatDialog("save");
  }
  return prevMenuExtraMat(action, arg);
};

(async function initMaterials() {
  await refreshMats();
  renderMatBar();
})();
