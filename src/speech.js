"use strict";
// Rozpoznawanie mowy na tym komputerze – whisper.cpp (licencja MIT, ggml-org) z modelem Whisper (MIT, OpenAI).
// Program i model pobierane są raz, na żądanie, z kontrolą sumy SHA-256. Serwer whisper nasłuchuje
// tylko na 127.0.0.1, nagrania nie są zapisywane na dysku dłużej niż trwa rozpoznawanie.
const { app, net } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const nodeNet = require("net");
const { spawn, execFile } = require("child_process");

const BIN = {
  version: "b5454",
  url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip",
  sha256: "6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb",
  size: 8928640,
};
const HF = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/";
const MODELS = {
  small: { file: "ggml-small-q5_1.bin", sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb", size: 190085487 },
  base: { file: "ggml-base-q5_1.bin", sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898", size: 59707625 },
};
// z paczki potrzebny jest tylko serwer i jego biblioteki (warianty ggml-cpu wybierają się same pod procesor)
const NEEDED = /^(whisper-server\.exe|whisper\.dll|ggml\.dll|ggml-base\.dll|ggml-cpu-[a-z0-9]+\.dll)$/i;
const VCREDIST = "https://aka.ms/vs/17/release/vc_redist.x64.exe";

const DIR = () => path.join(app.getPath("userData"), "glos");
const BIN_DIR = () => path.join(DIR(), "whisper-" + BIN.version);
const SERVER_EXE = () => path.join(BIN_DIR(), "whisper-server.exe");
const MARKER = () => path.join(BIN_DIR(), "gotowe.json");
const modelKey = (k) => (MODELS[k] ? k : "small");
const modelPath = (k) => path.join(DIR(), MODELS[modelKey(k)].file);

function binReady() {
  return fs.existsSync(SERVER_EXE()) && fs.existsSync(MARKER());
}
function modelReady(k) {
  try {
    return fs.statSync(modelPath(k)).size === MODELS[modelKey(k)].size;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- pobieranie
let dl = null; // { ctl: AbortController, progress }

async function fetchTo(url, dest, { sha256, size }, onChunk, signal) {
  const tmp = dest + ".part";
  const res = await net.fetch(url, { signal, redirect: "follow" });
  if (!res.ok) throw new Error(`Serwer odpowiedział błędem ${res.status}.`);
  const hash = crypto.createHash("sha256");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const out = fs.createWriteStream(tmp);
  let got = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const buf = Buffer.from(value);
      hash.update(buf);
      got += buf.length;
      if (got > size * 1.1) throw new Error("Pobierany plik jest większy niż powinien.");
      if (!out.write(buf)) await new Promise((r) => out.once("drain", r));
      onChunk(buf.length);
    }
    await new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));
  } catch (e) {
    out.destroy();
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  if (hash.digest("hex") !== sha256) {
    fs.rmSync(tmp, { force: true });
    throw new Error("Pobrany plik jest uszkodzony (niezgodna suma kontrolna). Spróbuj ponownie.");
  }
  fs.renameSync(tmp, dest);
}

function run(file, args) {
  return new Promise((resolve, reject) =>
    execFile(file, args, { windowsHide: true, timeout: 120000 }, (err, _out, stderr) => (err ? reject(new Error(String(stderr || err.message).trim())) : resolve())));
}

async function unzip(zip, dest) {
  const tar = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
  if (fs.existsSync(tar)) return run(tar, ["-xf", zip, "-C", dest]);
  const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  return run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `Expand-Archive -LiteralPath ${q(zip)} -DestinationPath ${q(dest)} -Force`]);
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

async function installBin(onChunk, signal) {
  const zip = path.join(DIR(), "whisper.zip");
  await fetchTo(BIN.url, zip, BIN, onChunk, signal);
  const tmp = path.join(DIR(), "rozpakuj-" + Date.now());
  fs.mkdirSync(tmp, { recursive: true });
  try {
    await unzip(zip, tmp);
    const files = walk(tmp).filter((f) => NEEDED.test(path.basename(f)));
    if (!files.some((f) => /whisper-server\.exe$/i.test(f))) throw new Error("W pobranej paczce brakuje programu whisper-server.");
    fs.rmSync(BIN_DIR(), { recursive: true, force: true });
    fs.mkdirSync(BIN_DIR(), { recursive: true });
    for (const f of files) fs.copyFileSync(f, path.join(BIN_DIR(), path.basename(f)));
    fs.writeFileSync(MARKER(), JSON.stringify({ version: BIN.version, sha256: BIN.sha256, date: new Date().toISOString() }));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(zip, { force: true });
  }
  // stare wersje programu
  for (const e of fs.readdirSync(DIR())) if (/^whisper-b\d+$/.test(e) && e !== path.basename(BIN_DIR())) fs.rmSync(path.join(DIR(), e), { recursive: true, force: true });
}

/** Pobiera to, czego brakuje (program i wybrany model). onProgress({ got, total, phase }). */
async function download(k, onProgress) {
  if (dl) throw new Error("Pobieranie już trwa.");
  k = modelKey(k);
  const needBin = !binReady(), needModel = !modelReady(k);
  const total = (needBin ? BIN.size : 0) + (needModel ? MODELS[k].size : 0);
  const ctl = new AbortController();
  dl = { ctl };
  let got = 0, last = 0, phase = needBin ? "program" : "model";
  const tick = (n) => {
    got += n;
    const now = Date.now();
    if (now - last > 250 || got >= total) {
      last = now;
      onProgress({ got, total, phase });
    }
  };
  try {
    if (needBin) await installBin(tick, ctl.signal);
    phase = "model";
    if (needModel) await fetchTo(HF + MODELS[k].file, modelPath(k), MODELS[k], tick, ctl.signal);
    onProgress({ got: total, total, phase: "gotowe" });
    return { ok: true };
  } catch (e) {
    if (ctl.signal.aborted) return { ok: false, canceled: true, error: "Przerwano pobieranie." };
    return { ok: false, error: friendly(e) };
  } finally {
    dl = null;
  }
}

function cancelDownload() {
  if (dl) dl.ctl.abort();
}

function friendly(e) {
  const m = String((e && e.message) || e);
  if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ENOTFOUND|ECONNRESET|ERR_CONNECTION|ETIMEDOUT|network/i.test(m)) return "Brak połączenia z internetem albo serwer nie odpowiada. Sprawdź połączenie i spróbuj ponownie.";
  if (/ENOSPC/i.test(m)) return "Za mało miejsca na dysku.";
  return m;
}

function remove() {
  stop();
  cancelDownload();
  fs.rmSync(DIR(), { recursive: true, force: true });
}

// ---------------------------------------------------------------- serwer whisper (model trzymany w pamięci)
let srv = null; // { proc, port, model, ready: Promise, log }
let idleTimer = null;
const threads = () => Math.max(2, Math.min(8, os.cpus().length || 4));

function freePort() {
  return new Promise((resolve, reject) => {
    const s = nodeNet.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function exitMessage(code, log) {
  // 0xC0000135 – brak biblioteki DLL (najczęściej Microsoft Visual C++ Redistributable)
  if (code === 3221225781 || code === -1073741515)
    return `Rozpoznawanie mowy potrzebuje bibliotek Microsoft Visual C++. Zainstaluj je ze strony Microsoft (${VCREDIST}) i spróbuj ponownie.`;
  if (code === 3221225501 || code === -1073741795) return "Procesor tego komputera nie obsługuje programu do rozpoznawania mowy.";
  return "Nie udało się uruchomić rozpoznawania mowy." + (log ? ` (${log.split("\n").filter(Boolean).slice(-1)[0].slice(0, 160)})` : "");
}

async function ensureServer(k) {
  k = modelKey(k);
  if (srv && srv.model === k) return srv.ready;
  stop();
  if (!binReady() || !modelReady(k)) throw new Error("Rozpoznawanie mowy nie jest jeszcze pobrane.");
  const port = await freePort();
  // Ścieżka względem katalogu serwera (..\ggml-….bin), nie pełna: whisper.cpp czyta argumenty jako UTF-8,
  // a Windows podaje je w stronie kodowej systemu – polskie litery w ścieżce (np. „Generator sprawdzianów”,
  // nazwa użytkownika „Łukasz”) psuły się i serwer padał przy wczytywaniu modelu. Katalog roboczy procesu
  // Windows przekazuje poprawnie (Unicode), więc względna, czysto ASCII-owa ścieżka zawsze trafia w plik.
  const args = ["-m", path.relative(BIN_DIR(), modelPath(k)), "--host", "127.0.0.1", "--port", String(port), "-l", "pl", "-t", String(threads()), "-bs", "1", "-bo", "1"];
  const proc = spawn(SERVER_EXE(), args, { cwd: BIN_DIR(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const me = { proc, port, model: k, log: "", exited: false };
  const keep = (d) => (me.log = (me.log + d.toString()).slice(-4000));
  proc.stdout.on("data", keep);
  proc.stderr.on("data", keep);
  me.ready = new Promise((resolve, reject) => {
    let done = false;
    proc.once("error", (e) => !done && ((done = true), reject(new Error(exitMessage(null, e.message)))));
    proc.once("exit", (code) => {
      me.exited = true;
      if (srv === me) srv = null;
      if (!done) {
        done = true;
        reject(new Error(exitMessage(code, me.log)));
      }
    });
    const t0 = Date.now();
    const poll = async () => {
      if (done) return;
      try {
        await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) });
        done = true;
        return resolve();
      } catch {}
      if (Date.now() - t0 > 30000) {
        done = true;
        try { proc.kill(); } catch {}
        return reject(new Error("Rozpoznawanie mowy nie uruchomiło się w 30 sekund."));
      }
      setTimeout(poll, 250);
    };
    setTimeout(poll, 300);
  });
  srv = me;
  me.ready.catch(() => srv === me && (srv = null));
  return me.ready;
}

function stop() {
  clearTimeout(idleTimer);
  if (srv && !srv.exited) {
    try { srv.proc.kill(); } catch {}
  }
  srv = null;
}

/** Uruchamia serwer z wyprzedzeniem (np. przy otwarciu odpytywania), żeby pierwsza odpowiedź była szybka. */
function warm(k) {
  if (!binReady() || !modelReady(k)) return;
  ensureServer(k).catch(() => {});
  bumpIdle();
}
function bumpIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(stop, 10 * 60 * 1000); // po 10 minutach bez użycia zwalniamy pamięć
}

// znaki spoza alfabetu łacińskiego = model „zgubił się” – wynik do odrzucenia
const FOREIGN = /[\u0400-\u04ff\u0590-\u06ff\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
// typowe „halucynacje” modelu przy ciszy lub szumie (napisy z filmów, podziękowania)
const JUNK = /amara\.org|napisy (stworzone|wykonane|przygotowa|by)|subskrybuj|dzięki za (obejrzenie|uwagę)|zapraszam (na|do) (kolejn|następn)|www\.|\.pl\b|\.com\b/i;

function clean(text) {
  let t = String(text || "")
    .replace(/\[[^\]]*\]|\*[^*]*\*|♪+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (JUNK.test(t) || FOREIGN.test(t)) return "";
  // zapętlenie („węgla węgla węgla…”) – zostaje jedno powtórzenie
  for (let k = 0; k < 3; k++) t = t.replace(/(?<![\p{L}\d-])([\p{L}\d-]+(?:[\s,]+[\p{L}\d-]+){0,3}?)(?:[\s,.]+\1(?![\p{L}\d-])){2,}/giu, "$1");
  if (/^[\s.,!?…-]*$/.test(t)) return "";
  return t;
}

let chain = Promise.resolve();
/** Rozpoznaje mowę z pliku WAV (16 kHz, mono, 16 bit). prompt – kontekst pytania (poprawia trudne słowa), lang – "pl" albo "en". */
function transcribe({ wav, prompt, model, lang }) {
  const job = chain.then(() => doTranscribe(wav, prompt, model, lang));
  chain = job.catch(() => {});
  return job;
}

async function doTranscribe(wav, prompt, model, lang) {
  const buf = Buffer.from(wav || []);
  if (buf.length < 44 + 3200 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("Nagranie jest puste albo uszkodzone.");
  if (buf.length > 16000 * 2 * 65) throw new Error("Nagranie jest za długie (najwyżej minuta).");
  const t0 = Date.now();
  await ensureServer(model);
  bumpIdle();
  const seconds = (buf.length - 44) / 32000;
  // Krótszy kontekst audio (domyślnie zawsze 30 s) przyspiesza kilkukrotnie. Poniżej ~15 s okna model bywa
  // kapryśny (gubi słowa, zapętla się) – stąd minimum 768 (pomiary na nagraniach odpowiedzi: 0 błędów).
  const ac = seconds >= 28 ? 0 : Math.max(768, Math.min(1500, Math.ceil(seconds * 50) + 64));
  const fd = new FormData();
  fd.append("file", new Blob([buf], { type: "audio/wav" }), "odpowiedz.wav");
  fd.append("response_format", "json");
  fd.append("language", lang === "en" ? "en" : "pl");
  fd.append("temperature", "0.0");
  fd.append("temperature_inc", "0"); // bez ponawiania z losowością: szybciej i bez „bełkotu”
  fd.append("audio_ctx", String(ac));
  if (prompt) fd.append("prompt", String(prompt).replace(/\s+/g, " ").trim().slice(0, 600));
  const res = await fetch(`http://127.0.0.1:${srv.port}/inference`, { method: "POST", body: fd, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`Rozpoznawanie mowy zwróciło błąd ${res.status}.`);
  const j = await res.json();
  if (j.error) throw new Error(String(j.error));
  return { text: clean(j.text), ms: Date.now() - t0, seconds: Math.round(seconds * 10) / 10 };
}

function status() {
  return {
    bin: binReady(),
    models: Object.fromEntries(Object.keys(MODELS).map((k) => [k, modelReady(k)])),
    sizes: { bin: BIN.size, ...Object.fromEntries(Object.entries(MODELS).map(([k, m]) => [k, m.size])) },
    downloading: Boolean(dl),
    running: Boolean(srv && !srv.exited),
    dir: DIR(),
  };
}

module.exports = { status, download, cancelDownload, remove, transcribe, warm, stop, MODELS };
