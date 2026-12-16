"use strict";
// Wczytywanie PDF, limit czasu na rozwiązanie, rozwiązywanie na tablecie lub telefonie (kod QR).

// ================== PDF → strony ==================
let pdfjsLib = null;
const PDF_BASE = "../../node_modules/pdfjs-dist/";
async function loadPdfJs() {
  if (!pdfjsLib) {
    pdfjsLib = await import(PDF_BASE + "build/pdf.min.mjs");
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(PDF_BASE + "build/pdf.worker.min.mjs", location.href).href;
  }
  return pdfjsLib;
}

/** „1-3, 5, 8-9” → [1,2,3,5,8,9] (w granicach 1..n). */
function parseRange(str, n) {
  const out = new Set();
  for (const part of String(str).split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if (!m) return null;
    let a = +m[1], b = m[2] ? +m[2] : a;
    if (a > b) [a, b] = [b, a];
    for (let i = Math.max(1, a); i <= Math.min(n, b); i++) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}

let pdfResolve = null;
function askPdfPages(name, n, room) {
  $("#pdf-name").textContent = name;
  $("#pdf-info").textContent = `${n} ${plural(n, "strona", "strony", "stron")}. Możesz dodać jeszcze ${room} ${plural(room, "stronę", "strony", "stron")}.`;
  $("#pdf-range").value = n <= Math.min(room, 10) ? `1-${n}` : "";
  $("#pdf-error").textContent = "";
  $("#modal-pdf").classList.remove("hidden");
  setTimeout(() => $("#pdf-range").focus(), 50);
  return new Promise((r) => (pdfResolve = (v) => ((pdfResolve = null), $("#modal-pdf").classList.add("hidden"), r(v))));
}
$("#btn-pdf-ok").addEventListener("click", () => {
  const n = +$("#pdf-range").dataset.n || 0;
  const pages = parseRange($("#pdf-range").value, n);
  if (!pages || !pages.length) return ($("#pdf-error").textContent = "Wpisz numery stron, np. 12-15 albo 3, 7, 9.");
  pdfResolve && pdfResolve(pages);
});
$("#btn-pdf-cancel").addEventListener("click", () => pdfResolve && pdfResolve(null));
$("#pdf-range").addEventListener("keydown", (e) => e.key === "Enter" && $("#btn-pdf-ok").click());

const isPdf = (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

async function openPdf(file) {
  const lib = await loadPdfJs();
  return lib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    wasmUrl: PDF_BASE + "wasm/",
    standardFontDataUrl: PDF_BASE + "standard_fonts/",
    cMapUrl: PDF_BASE + "cmaps/",
    iccUrl: PDF_BASE + "iccs/",
  }).promise;
}

/** Strona PDF jako JPEG (dłuższy bok ok. 2200 px). */
async function renderPdfPage(doc, p) {
  const page = await doc.getPage(p);
  const v1 = page.getViewport({ scale: 1 });
  const scale = Math.min(4, 2200 / Math.max(v1.width, v1.height));
  const vp = page.getViewport({ scale });
  const c = document.createElement("canvas");
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  // intent „print” – renderowanie nie czeka na odświeżenie okna (działa też, gdy program jest zminimalizowany)
  await page.render({ canvasContext: ctx, viewport: vp, canvas: c, intent: "print" }).promise;
  page.cleanup();
  return new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
}

/** Wszystkie strony PDF (do limitu) jako pliki JPEG – np. skan rozwiązanej kartki. */
async function pdfToImages(file, max = 8) {
  const doc = await openPdf(file);
  try {
    const out = [];
    for (let p = 1; p <= Math.min(doc.numPages, max); p++) out.push(new File([await renderPdfPage(doc, p)], `${file.name} – str. ${p}.jpg`, { type: "image/jpeg" }));
    return out;
  } finally {
    doc.destroy();
  }
}

/** Zamienia pliki PDF na obrazy stron (pozostałe pliki bez zmian). */
async function expandPdfs(files) {
  if (!files.some(isPdf)) return files;
  const out = [];
  for (const f of files) {
    if (!isPdf(f)) {
      out.push(f);
      continue;
    }
    const room = MAX_PAGES - state.pages.length - out.length;
    if (room <= 0) {
      toast(`Można dodać maksymalnie ${MAX_PAGES} stron.`, true);
      break;
    }
    let doc;
    try {
      doc = await openPdf(f);
    } catch (e) {
      console.error(e);
      toast(/password/i.test(String(e && e.name)) ? `Plik ${f.name} jest zabezpieczony hasłem.` : `Nie udało się otworzyć pliku ${f.name}.`, true);
      continue;
    }
    try {
      const n = doc.numPages;
      $("#pdf-range").dataset.n = n;
      let pages = n === 1 ? [1] : await askPdfPages(f.name, n, room);
      if (!pages) continue;
      if (pages.length > room) {
        toast(`Wczytuję pierwsze ${room} z wybranych stron (limit ${MAX_PAGES} stron).`, true);
        pages = pages.slice(0, room);
      }
      const base = f.name.replace(/\.pdf$/i, "");
      for (const [i, p] of pages.entries()) {
        toast(`PDF „${base}”: przygotowuję stronę ${i + 1} z ${pages.length}…`, false, 60000);
        out.push(new File([await renderPdfPage(doc, p)], `${base} – str. ${p}.jpg`, { type: "image/jpeg" }));
      }
      $("#toast").classList.add("hidden");
    } catch (e) {
      console.error(e);
      toast(`Nie udało się przygotować stron z pliku ${f.name}.`, true);
    } finally {
      doc.destroy();
    }
  }
  return out;
}

// ================== limit czasu na rozwiązanie (opcjonalny) ==================
const timeLimit = () => Number(state.settings.timeLimit) || 0;
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
function timeLeft() {
  const s = state.solve;
  return timeLimit() && s.timerStartedAt ? Math.max(0, timeLimit() * 60 - Math.floor((Date.now() - s.timerStartedAt) / 1000)) : null;
}

/** Przed startem odliczania – ekran „Zaczynam”. true = zadania jeszcze ukryte. */
function solveGate() {
  const s = state.solve;
  if (!timeLimit() || s.finished || s.timerStartedAt || s.paper) return false;
  const t = state.test;
  $("#sheet-solve").innerHTML = `
    <div class="s-gate">
      <div class="gate-ico"><svg><use href="#i-clock"/></svg></div>
      <h1>${esc(t.title)}</h1>
      <p>${t.questions.length} ${plural(t.questions.length, "zadanie", "zadania", "zadań")} · limit czasu</p>
      <div class="s-gate-time">${timeLimit()} min</div>
      <p class="muted">Czas zacznie płynąć po kliknięciu „Zaczynam”. Gdy minie, sprawdzian zakończy się sam.</p>
      <div class="s-namerow">Imię: <input class="s-name" data-sinput="name" value="${esc(s.name)}" placeholder="wpisz swoje imię" /></div>
      <button class="btn primary cta" data-gate="start">Zaczynam</button>
    </div>`;
  return true;
}

function timerHtml() {
  const left = timeLeft();
  if (left == null || state.solve.finished) return state.solve.timeUp ? `<div class="s-timer up"><svg><use href="#i-clock"/></svg> Czas minął – sprawdzian zakończył się automatycznie.</div>` : "";
  return `<div class="s-timer ${left <= 60 ? "low" : ""}" id="s-timer"><svg><use href="#i-clock"/></svg><span>Zostało ${mmss(left)}</span></div>`;
}

$("#sheet-solve").addEventListener("click", (e) => {
  if (!e.target.closest('[data-gate="start"]')) return;
  state.solve.timerStartedAt = state.solve.startedAt = Date.now();
  renderSolve();
});

setInterval(() => {
  const s = state.solve;
  if (!state.test || !timeLimit() || !s.timerStartedAt || s.finished || s.paper) return;
  const left = timeLeft();
  const el = $("#s-timer");
  if (el) {
    el.querySelector("span").textContent = `Zostało ${mmss(left)}`;
    el.classList.toggle("low", left <= 60);
  }
  if (left <= 0) {
    s.finished = true;
    s.timeUp = true;
    s.finishedAt = Date.now();
    recordHistory();
    if (state.view === "solve") renderSolveKeepScroll();
    toast("Czas minął – sprawdzian zakończył się automatycznie.", false, 7000);
  }
}, 1000);

// ================== rozwiązywanie na tablecie / telefonie ==================
let share = null; // { test, snap, group, url, kind: "test"|"quiz", audience: "single"|"class" }
// adres i numer sprawdzianu dla tabletu – te same przy ponownym udostępnieniu tego samego sprawdzianu
// (tablet z otwartą stroną nie traci odpowiedzi, gdy rodzic zatrzyma i wznowi udostępnianie,
// także po ponownym otwarciu sprawdzianu z Biblioteki – kluczem jest numer w Bibliotece)
const shareMemo = new Map();
const shareMemoKey = (t) => t.libId || t;
let tabletKind = "test";

/** Sprawdzian dla tabletu – BEZ poprawnych odpowiedzi. */
function studentTest(t = state.test) {
  return {
    id: newId("r"),
    mode: "test",
    title: t.title + (t.groups ? ` – grupa ${t.group}` : ""),
    subject: t.subject || state.settings.subject || "",
    lang: testLangOf(t),
    slang: speechLangs(t), // języki czytania na głos (z treści sprawdzianu)
    timeLimit: timeLimit(),
    questions: t.questions.map((q) => {
      const f = fmtOf(q);
      const o = { id: q.id, format: f, question: q.question, points: q.points, figures: (q.figures || []).map((fg) => fg.cropUrl) };
      if (f === "abc") o.options = q.options;
      if (f === "tf") o.statements = q.statements.map((s) => s.text);
      if (f === "match") Object.assign(o, { left: q.left, right: q.right });
      if (f === "gap") {
        o.items = q.items.map((g) => {
          const [before, ...rest] = String(g.text).split(BLANK);
          return { before, after: rest.join(" ") };
        });
        o.bank = q.bank || null;
      }
      return o;
    }),
  };
}

function setTabletStatus(html) {
  $("#tablet-status").innerHTML = html;
}

/**
 * Uruchamia udostępnianie: kind – „test” (sprawdzian) albo „quiz” (quiz-gra), audience – „single” albo „class”.
 * Przy quizie klucz odpowiedzi zostaje na komputerze – tablet pyta serwer o każdą odpowiedź.
 */
async function startShare(kind, audience) {
  const t = state.test;
  const base = { requireName: audience === "class", defaultName: audience === "class" ? "" : (typeof profileName === "function" ? profileName() : "") || state.solve.name || "" };
  const memoKey = `${kind}:${t.group || ""}`;
  const memo = audience === "single" ? (shareMemo.get(shareMemoKey(t)) || {})[memoKey] : null;
  let payload;
  if (kind === "quiz") {
    const items = buildQuizItems(t);
    if (items.length < 3) return { ok: false, error: "Quiz potrzebuje co najmniej 3 pytań zamkniętych (ABC, prawda/fałsz, dopasowanie lub luki)." };
    payload = { test: { id: newId("r"), mode: "quiz", title: t.title + (t.groups ? ` – grupa ${t.group}` : ""), subject: t.subject || state.settings.subject || "", items: items.map(publicQuizItem), ...base }, key: items };
  } else {
    payload = { test: { ...studentTest(t), ...base } };
    // ten sam numer – tablet zachowa wpisane odpowiedzi po odświeżeniu strony; po oddaniu odpowiedzi
    // kolejne udostępnienie to czysty sprawdzian (np. dla rodzeństwa na tym samym tablecie)
    if (memo && !memo.used) payload.test.id = memo.id;
  }
  if (memo) payload.token = memo.token;
  const res = await window.api.remoteStart(payload);
  if (res.ok) {
    // migawka: sprawdzian i grupa w chwili udostępnienia – odpowiedzi sprawdzamy według niej,
    // nawet gdy w programie otwarto w międzyczasie inny sprawdzian
    share = { test: t, snap: { ...t, questions: t.questions, group: t.group }, group: t.group || null, url: res.url, kind, audience, items: payload.key || null, memoKey };
    if (audience === "single" && res.token) shareMemo.set(shareMemoKey(t), { ...(shareMemo.get(shareMemoKey(t)) || {}), [memoKey]: { id: payload.test.id, token: res.token, used: false } });
  }
  renderShareChip();
  return res;
}

async function openTablet(kind = tabletKind) {
  const t = state.test;
  if (!t || !t.questions.length) return toast("Najpierw wygeneruj sprawdzian.", true);
  tabletKind = kind;
  document.querySelectorAll("#tablet-kind button").forEach((b) => b.classList.toggle("active", b.dataset.kind === kind));
  $("#modal-tablet").classList.remove("hidden");
  $("#tablet-qr").removeAttribute("src");
  $("#tablet-url").textContent = "Uruchamiam…";
  $("#tablet-others").innerHTML = "";
  setTabletStatus("");
  const res = await startShare(kind, "single");
  if (!res.ok) {
    $("#tablet-url").textContent = "";
    setTabletStatus(`<span class="err">${esc(res.error)}</span>`);
    return;
  }
  $("#tablet-qr").src = res.qr;
  $("#tablet-url").textContent = res.url;
  $("#tablet-others").innerHTML = res.others.length ? `Jeśli tablet nie otwiera strony, spróbuj: ${res.others.map((u) => `<code>${esc(u)}</code>`).join(" ")}` : "";
  setTabletStatus(`<span class="spinner small"></span> Czekam, aż tablet otworzy ${kind === "quiz" ? "quiz" : "sprawdzian"}…`);
}

function renderShareChip() {
  const slot = $("#tablet-slot");
  if (!slot) return;
  // wskaźnik aktywnego udostępniania (samo uruchamianie jest w menu „Rozwiąż inaczej”)
  slot.innerHTML = share
    ? `<button class="gadd live" data-tablet="open" title="Udostępnianie działa – kliknij, aby zobaczyć kod i wyniki">${share.audience === "class" ? "Klasa na żywo" : share.kind === "quiz" ? "Quiz na tablecie" : "Tablet połączony"}</button>`
    : "";
  const live = $("#nav-class-live");
  if (live) live.classList.toggle("hidden", !(share && share.audience === "class"));
}

async function stopShare() {
  await window.api.remoteStop();
  share = null;
  renderShareChip();
}

$("#btn-tablet-stop").addEventListener("click", async () => {
  await stopShare();
  $("#modal-tablet").classList.add("hidden");
  toast("Zatrzymano udostępnianie na tablecie.");
});
$("#btn-tablet-close").addEventListener("click", () => $("#modal-tablet").classList.add("hidden"));
$("#btn-tablet-refresh").addEventListener("click", () => openTablet());
$("#tablet-kind").addEventListener("click", (e) => {
  const b = e.target.closest("[data-kind]");
  if (b && b.dataset.kind !== tabletKind) openTablet(b.dataset.kind);
});
$("#btn-tablet-class").addEventListener("click", () => {
  $("#modal-tablet").classList.add("hidden");
  openClass(tabletKind);
});
$("#modebar-extra").addEventListener("click", (e) => {
  if (!e.target.closest('[data-tablet="open"]')) return;
  if (share && share.audience === "class") openClass(share.kind, true);
  else openTablet();
});

window.api.onRemoteEvent((ev) => {
  if (ev.type === "opened" && share && share.audience === "single") setTabletStatus(`<span class="ok-dot"></span> Tablet otworzył ${share.kind === "quiz" ? "quiz – gra trwa" : "sprawdzian. Czekam na odpowiedzi"}…`);
  if (ev.type === "stopped") {
    share = null;
    renderShareChip();
  }
});

/** Bezpieczne odczytanie odpowiedzi z tabletu (tylko znane zadania i typy). */
function sanitizeAnswers(raw, t = state.test) {
  const out = {};
  for (const q of t.questions) {
    const a = raw[q.id];
    if (a == null) continue;
    const f = fmtOf(q);
    const obj = (fn) => (typeof a === "object" && !Array.isArray(a) ? Object.fromEntries(Object.entries(a).filter(([k]) => /^\d+$/.test(k)).map(([k, v]) => [k, fn(v)]).filter(([, v]) => v !== undefined)) : undefined);
    if (f === "abc" && Number.isInteger(a) && a >= 0 && a < q.options.length) out[q.id] = a;
    if (f === "tf") out[q.id] = obj((v) => (typeof v === "boolean" ? v : undefined));
    if (f === "match") out[q.id] = obj((v) => (Number.isInteger(v) && v >= 0 && v < q.right.length ? v : undefined));
    if (f === "gap") out[q.id] = obj((v) => (typeof v === "string" ? v.slice(0, 200) : undefined));
    if (f === "open" && typeof a === "string") out[q.id] = a.slice(0, 5000);
  }
  return out;
}

window.api.onRemoteSubmission(async (sub) => {
  try {
    // quiz-gra i tryb klasy – obsługa w features4.js
    if (share && (share.kind === "quiz" || share.audience === "class") && typeof onShareSubmission === "function") return window.api.remoteResult(sub.id, await onShareSubmission(sub));
    if (!share) return window.api.remoteResult(sub.id, { error: "closed" });
    // Odpowiedzi sprawdzamy według sprawdzianu, który był udostępniony – niezależnie od tego,
    // co jest teraz otwarte w programie. Wynik zawsze trafia do historii.
    const st = share.snap || share.test;
    const now = Date.now();
    const sec = Math.max(0, sub.seconds || 0) * 1000;
    const s = { answers: sanitizeAnswers(sub.answers || {}, st), openPoints: {}, aiGrades: {}, finished: true, revealed: false, name: sub.name || "", historyId: null, startedAt: now - sec, finishedAt: now, timerStartedAt: now - sec, timeUp: Boolean(sub.timeUp), remote: true };
    const marks = {};
    for (const q of st.questions) {
      const r = solveScore(q, s);
      marks[q.id] = r.auto ? { score: r.score, max: q.points } : null;
    }
    const tot = solveTotals(s, st);
    // pokazujemy wynik od razu, jeśli ten sprawdzian jest otwarty, a na komputerze nikt akurat nie rozwiązuje
    const localBusy = state.solve && !state.solve.finished && !state.solve.remote && Object.keys(state.solve.answers || {}).length > 0;
    const show = state.test === share.test && !localBusy;
    if (show) {
      if (state.test.groups && share.group && state.test.group !== share.group) switchGroup(share.group);
      state.solve = s;
      await recordHistory();
    } else {
      const entry = historyEntry(st, s);
      await window.api.historySave(entry);
      if (typeof afterHistory === "function") await afterHistory(entry, share.test, s);
    }
    await window.api.remoteResult(sub.id, { closed: tot.closed, closedMax: tot.closedMax, openMax: tot.openMax, grade: tot.openGraded ? gradeFor(tot.total, tot.max) : "", marks });
    const memo = (shareMemo.get(shareMemoKey(share.test)) || {})[share.memoKey];
    if (memo) memo.used = true;
    const who = sub.name ? sub.name : "Uczeń";
    const pts = `${String(tot.closed).replace(".", ",")} / ${tot.closedMax} pkt za zadania zamknięte`;
    setTabletStatus(`<span class="ok-dot"></span> <b>${esc(who)}</b> przesłał(a) odpowiedzi: ${pts}${tot.openMax ? " + zadania otwarte do oceny" : ""}.`);
    if (show) {
      state.view = "solve";
      state.keyUnlocked = false;
      renderPreview();
      syncUi();
      $(".main").scrollTop = $(".main").scrollHeight;
      toast(`${who}: odpowiedzi z tabletu – ${pts}.${tot.openMax ? " Oceń zadania otwarte." : ""}`, false, 9000);
    } else toast(`${who}: odpowiedzi z tabletu (${pts}) zapisane w Historii wyników – „${st.title}”.`, false, 10000);
  } catch (e) {
    console.error(e);
    window.api.remoteResult(sub.id, { error: "internal" });
  }
});

// ================== menu, odświeżanie ==================
const prevMenuExtra = onMenuExtra;
onMenuExtra = function (action, arg) {
  if (action === "tablet") return openTablet();
  return prevMenuExtra(action, arg);
};
const prevGroupSwitch = renderGroupSwitch;
renderGroupSwitch = function () {
  prevGroupSwitch();
  renderShareChip();
};
