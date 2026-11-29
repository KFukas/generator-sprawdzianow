"use strict";
// Głos: czytanie pytań na głos (głosy syntezatora Windows), odpowiedzi mówione (whisper.cpp na tym komputerze),
// „Odpytywanie na głos” (pytanie po pytaniu) i przyciski głosu w trybie „Rozwiąż”. Ładowany po features4.js.

const VOX_DEFAULTS = { voiceName: "", voiceNameEn: "", rate: 1, model: "base", buttons: true, feedback: true, autoRead: true, autoListen: true };
const vox = { prefs: { ...VOX_DEFAULTS }, st: null, dl: null, rec: null, reading: null, test: null };

const voxSttReady = () => Boolean(vox.st && vox.st.bin && vox.st.models && vox.st.models[vox.prefs.model]);
const voxMb = (b) => Math.round((b || 0) / 1e6);
async function voxRefresh() {
  try {
    vox.st = await window.api.voiceStatus();
  } catch {}
  return vox.st;
}
const voxSave = () => window.api.storeSet("voice", vox.prefs);

// ================== czytanie na głos ==================
function voxVoices() {
  try {
    return speechSynthesis.getVoices();
  } catch {
    return [];
  }
}
const voxPlVoices = () => voxVoices().filter((v) => /^pl([-_]|$)/i.test(v.lang));
const voxEnVoices = () => voxVoices().filter((v) => /^en([-_]|$)/i.test(v.lang));
/** Głos dla języka: wybrany w ustawieniach, a jeśli go nie ma – Paulina / Zira (albo pierwszy dostępny). */
function voxPickVoice(lang = "pl") {
  if (lang === "en") {
    const en = voxEnVoices();
    return en.find((v) => v.name === vox.prefs.voiceNameEn) || en.find((v) => /zira|aria|jenny/i.test(v.name)) || en.find((v) => /en[-_]US/i.test(v.lang)) || en[0] || null;
  }
  const pl = voxPlVoices();
  return pl.find((v) => v.name === vox.prefs.voiceName) || pl.find((v) => /paulina/i.test(v.name)) || pl[0] || voxVoices().find((v) => v.name === vox.prefs.voiceName) || null;
}

function voxSplit(text) {
  const parts = String(text || "").replace(/\s+/g, " ").trim().match(/[^.!?…;:]+[.!?…;:]*\s*/g) || [];
  const out = [];
  let cur = "";
  for (const p of parts) {
    if (cur && (cur + p).length > 220) {
      out.push(cur.trim());
      cur = "";
    }
    cur += p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

let voxToken = 0;
/**
 * Czyta na głos. input – tekst (po polsku) albo fragmenty [{ text, lang: "pl" | "en" }] czytane właściwym głosem.
 * Promise: true = przeczytane do końca, false = przerwane.
 */
function voxSay(input) {
  voxHush();
  const token = ++voxToken;
  const parts = Array.isArray(input) ? input : [{ text: input, lang: "pl" }];
  const chunks = parts.flatMap((p) => voxSplit(p.text).map((text) => ({ text, lang: p.lang === "en" ? "en" : "pl" })));
  if (!chunks.length || !("speechSynthesis" in window)) return Promise.resolve(false);
  return new Promise((resolve) => {
    let i = 0, guard = 0;
    const next = () => {
      clearTimeout(guard);
      if (token !== voxToken) return resolve(false);
      if (i >= chunks.length) return resolve(true);
      const chunk = chunks[i++];
      const u = new SpeechSynthesisUtterance(chunk.text);
      const v = voxPickVoice(chunk.lang);
      if (v) u.voice = v;
      u.lang = v ? v.lang : chunk.lang === "en" ? "en-US" : "pl-PL";
      u.rate = Math.max(0.6, Math.min(1.6, Number(vox.prefs.rate) || 1));
      u.onend = next;
      u.onerror = next;
      // zabezpieczenie: gdyby syntezator nie zgłosił końca, nie czekamy w nieskończoność
      guard = setTimeout(next, 4000 + (chunk.text.length * 110) / u.rate);
      speechSynthesis.speak(u);
    };
    setTimeout(next, 40);
  });
}
function voxHush() {
  voxToken++;
  try {
    speechSynthesis.cancel();
  } catch {}
  if (vox.reading) vox.reading.classList.remove("speaking");
  vox.reading = null;
}

const voxDot = (s) => {
  s = String(s || "").trim();
  return !s ? "" : /[.?!:…]$/.test(s) ? s : s + ".";
};
const voxBlank = (s) => String(s || "").split(BLANK).join(" … luka … ").replace(/_{2,}|\.{4,}|…{2,}/g, " … luka … ");

// słowa łączące w czytanym tekście – w języku poleceń sprawdzianu
const VOX_TXT = {
  pl: {
    task: "Zadanie", choose: "Do wyboru:", bank: "Wyrazy do wyboru:", tf: "Prawda czy fałsz?", match: "Co pasuje do:", fill: "Uzupełnij:",
    praise: ["Dobrze!", "Brawo!", "Świetnie!", "Tak, dobrze!"], wrong: "Niestety nie. Poprawna odpowiedź:", saved: "Zapisane.",
    notHeard: "Nie usłyszałem. Powtórz, proszę.", notUnderstood: "Nie zrozumiałem.", truth: ["prawda", "fałsz"],
    hint: { tf: "Powiedz „prawda” albo „fałsz”.", gap: "Powiedz brakujące słowo.", choice: "Powiedz literę, na przykład „be”, albo całą odpowiedź." },
    end: (a, b, open) => `Koniec! Za zadania zamknięte masz ${a} na ${b} punktów.${open ? " Odpowiedzi otwarte oceni rodzic." : ""}`,
  },
  en: {
    task: "Task", choose: "Choose from:", bank: "Words in the box:", tf: "True or false?", match: "What matches:", fill: "Fill in the gap:",
    praise: ["Well done!", "Great!", "Correct!", "Good job!"], wrong: "Not quite. The correct answer is:", saved: "Saved.",
    notHeard: "I didn't hear you. Please say it again.", notUnderstood: "Sorry, I didn't understand.", truth: ["true", "false"],
    hint: { tf: "Say true or false.", gap: "Say the missing word.", choice: "Say the letter, for example B, or the whole answer." },
    end: (a, b, open) => `Well done! You got ${a} out of ${b} points for the closed tasks.${open ? " Your open answers will be checked by a parent." : ""}`,
  },
};
/** Fragmenty do czytania: def – język, gdy nie da się rozpoznać; w sprawdzianie z angielskiego cytaty czytane po angielsku. */
const voxParts = (text, def, quoted = speechLangs().cl) => QuizGame.speechParts(String(text || "").split(BLANK).join("___"), def, quoted);
/** Język listy w zadaniu (odpowiedzi, kolumna par, ramka) – z jej treści, z polecenia albo domyślny. */
const voxCol = (q, list, def, other) => QuizGame.colLang(list, q.question, def, other);
/** Język odpowiedzi ucznia (rozpoznawanie mowy): język odpowiedzi do wyboru / wyrazów z ramki; prawda/fałsz – jak litery na kartce. */
function voxAnswerLang(q, kind, k, def = speechLangs().cl, tl = tfLetters()[0] === "T" ? "en" : "pl") {
  if (kind === "abc") return voxCol(q, q.options, def);
  if (kind === "match") return voxCol(q, q.right, def, voxCol(q, q.left, def));
  if (kind === "gap") return voxCol(q, [...(q.bank || []), q.items[k].answer], def);
  if (kind === "tf") return tl;
  return def;
}
const voxJoin = (...groups) => {
  const out = [];
  for (const p of groups.flat(Infinity)) {
    if (!p || !p.text) continue;
    const last = out[out.length - 1];
    if (last && last.lang === p.lang) last.text += " " + p.text;
    else out.push({ ...p });
  }
  return out;
};

/** Zadanie do przeczytania (tryb „Rozwiąż”): polecenia w języku poleceń, treść w języku sprawdzianu. */
function voxTaskText(q, i, t = state.test) {
  const f = fmtOf(q);
  const { il, cl } = speechLangs(t), T = VOX_TXT[il];
  const P = (x, def) => voxParts(voxDot(x), def, cl);
  const C = (list, other) => voxCol(q, list, cl, other);
  const head = voxJoin(i != null ? [{ text: `${T.task} ${i + 1}.`, lang: il }] : [], P(q.question, il));
  if (f === "abc") {
    const ol = C(q.options);
    return voxJoin(head, q.options.map((o, k) => P(`${letter(k)}: ${o}`, ol)));
  }
  if (f === "tf") {
    const sl = C(q.statements.map((x) => x.text));
    return voxJoin(head, q.statements.map((s, k) => P(`${k + 1}. ${s.text}`, sl)));
  }
  if (f === "match") {
    const ll = C(q.left), rl = C(q.right, ll);
    return voxJoin(head, q.left.map((l, k) => P(`${k + 1}. ${l}`, ll)), [{ text: T.choose, lang: il }], q.right.map((r, j) => P(`${letter(j)}: ${r}`, rl)));
  }
  if (f === "gap") {
    const gl = C(q.items.map((x) => x.text));
    return voxJoin(head, q.bank ? [{ text: T.bank, lang: il }, { text: q.bank.join(", ") + ".", lang: C(q.bank) }] : [], q.items.map((g, k) => P(`${k + 1}. ${g.text}`, gl)));
  }
  return head;
}

// ================== nagrywanie odpowiedzi ==================
function voxMicError(e) {
  const n = e && e.name;
  if (n === "NotAllowedError" || n === "SecurityError")
    return "Brak dostępu do mikrofonu. Włącz go w Ustawieniach Windows: Prywatność i zabezpieczenia → Mikrofon (także „Zezwalaj aplikacjom klasycznym na dostęp do mikrofonu”).";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "Nie znaleziono mikrofonu. Podłącz mikrofon albo słuchawki z mikrofonem.";
  if (n === "NotReadableError" || n === "AbortError") return "Mikrofon jest zajęty przez inny program albo niedostępny.";
  return "Nie udało się włączyć mikrofonu.";
}

/** WAV 16 kHz, mono, 16 bit – z przycięciem ciszy i wyrównaniem głośności. */
async function voxToWav(audio, fromMs, toMs) {
  const dur = audio.duration;
  const start = fromMs >= 0 ? Math.max(0, fromMs / 1000 - 0.4) : 0;
  const end = toMs >= 0 ? Math.min(dur, toMs / 1000 + 0.6) : dur;
  const len = Math.max(1, Math.ceil((end - start) * 16000));
  const off = new OfflineAudioContext(1, len, 16000);
  const src = off.createBufferSource();
  src.buffer = audio;
  src.connect(off.destination);
  src.start(0, start, end - start);
  const pcm = (await off.startRendering()).getChannelData(0);
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  const gain = peak > 0.001 && peak < 0.6 ? Math.min(8, 0.9 / peak) : 1;
  const pad = 16000 * 0.25; // krótka cisza na końcu pomaga modelowi domknąć zdanie
  const total = Math.max(pcm.length + pad, 16000 * 1.1);
  const buf = new ArrayBuffer(44 + total * 2);
  const v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, k) => v.setUint8(o + k, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + total * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, total * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i] * gain)) * 0x7fff, true);
  return { wav: new Uint8Array(buf), seconds: (end - start) };
}

/**
 * Nagrywa odpowiedź. Kończy się sama po chwili ciszy (albo przyciskiem „Gotowe”).
 * Zwraca { done: Promise<{wav, seconds, speech} | {error} | null>, stop(), cancel() }.
 */
function voxRecord(opts = {}) {
  const o = { maxMs: 30000, silenceMs: 1300, waitMs: 8000, onLevel: null, ...opts };
  let stream = null, ctx = null, rec = null, timer = 0, ended = false, cancelled = false, manual = false;
  let speechStart = -1, lastVoice = -1, t0 = 0, floor = 0, floorN = 0, loud = 0;
  const chunks = [];
  let resolveDone;
  const done = new Promise((r) => (resolveDone = r));
  const cleanup = () => {
    clearInterval(timer);
    if (stream) stream.getTracks().forEach((t) => t.stop());
  };
  const finish = (cancel) => {
    if (ended) return;
    ended = true;
    cancelled = cancel;
    clearInterval(timer);
    if (rec && rec.state !== "inactive") rec.stop();
    else {
      cleanup();
      resolveDone(null);
    }
  };
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      ended = true;
      return resolveDone({ error: voxMicError(e) });
    }
    if (ended) {
      cleanup();
      return resolveDone(null);
    }
    ctx = new AudioContext();
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const data = new Float32Array(an.fftSize);
    rec = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
    rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      cleanup();
      if (cancelled) {
        ctx.close().catch(() => {});
        return resolveDone(null);
      }
      try {
        const audio = await ctx.decodeAudioData(await new Blob(chunks, { type: "audio/webm" }).arrayBuffer());
        ctx.close().catch(() => {});
        const speech = speechStart >= 0;
        const out = await voxToWav(audio, speech ? speechStart : -1, speech ? lastVoice : -1);
        resolveDone({ ...out, speech: speech || manual });
      } catch {
        resolveDone({ error: "Nie udało się odczytać nagrania. Spróbuj jeszcze raz." });
      }
    };
    rec.start(200);
    t0 = performance.now();
    timer = setInterval(() => {
      an.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      const t = performance.now() - t0;
      if (t < 350) {
        floor += rms;
        floorN++;
      }
      const thr = Math.max(0.012, Math.min(0.04, (floorN ? floor / floorN : 0.005) * 2.5));
      const voiced = t >= 350 && rms > thr;
      if (o.onLevel) o.onLevel(Math.min(1, rms / 0.12), voiced);
      if (voiced) {
        loud += 50;
        if (loud >= 150 && speechStart < 0) speechStart = Math.max(0, t - loud);
        lastVoice = t;
      } else loud = Math.max(0, loud - 25);
      if (speechStart >= 0 && t - lastVoice > o.silenceMs) finish(false);
      else if (speechStart < 0 && t > o.waitMs) finish(false);
      else if (t > o.maxMs) finish(false);
    }, 50);
  })();
  return {
    done,
    stop: () => {
      manual = true;
      finish(false);
    },
    cancel: () => finish(true),
  };
}

/** Nagranie + rozpoznanie (lang: "pl" / "en"). ui: { onLevel, onState("listening"|"thinking") }. null = przerwane. */
async function voxHear(prompt, ui = {}, lang = "pl") {
  if (!voxSttReady()) return { error: "Rozpoznawanie mowy nie jest pobrane.", setup: true };
  if (vox.rec) vox.rec.cancel();
  const rec = (vox.rec = voxRecord({ onLevel: ui.onLevel }));
  if (ui.onState) ui.onState("listening");
  const r = await rec.done;
  if (vox.rec === rec) vox.rec = null;
  if (!r) return null;
  if (r.error) return r;
  if (!r.speech) return { error: "Nic nie usłyszałem. Spróbuj jeszcze raz – mów trochę głośniej albo bliżej mikrofonu.", silent: true };
  if (ui.onState) ui.onState("thinking");
  const t = await window.api.voiceTranscribe(r.wav, prompt || "", vox.prefs.model, lang === "en" ? "en" : "pl");
  if (!t.ok) return { error: t.error };
  if (!t.text) return { error: "Nie rozpoznałem słów. Spróbuj jeszcze raz, wyraźnie i blisko mikrofonu.", silent: true };
  return { text: t.text, ms: t.ms };
}

// ================== rozumienie odpowiedzi mówionej ==================
const voxStrip = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").replace(/Ł/g, "L");
const voxNorm = (s) => voxStrip(normAns(s));
function voxLev(a, b) {
  if (a === b) return 0;
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}
const voxSim = (a, b) => (!a || !b ? 0 : 1 - voxLev(a, b) / Math.max(a.length, b.length));
/** Szkielet spółgłoskowy słowa „po brzmieniu” (sz/cz/j/dż → j, c przed e/i → s, k/c/q → k, bez samogłosek). */
const voxSound = (w) =>
  String(w)
    .replace(/sh|sch|ch|cz|sz|rz|dz|dg|j|ge|gi|zh/g, "j")
    .replace(/ph/g, "f")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/ck|q|c|x/g, "k")
    .replace(/z/g, "s")
    .replace(/w/g, "v")
    .replace(/[aeiouyh']/g, "")
    .replace(/(.)\1+/g, "$1");
const voxHas = (hay, needle) => (" " + hay + " ").includes(" " + needle + " ");
// liczebniki porządkowe → cyfry rzymskie („Mieszko pierwszy” = „Mieszko I”)
const VOX_ORD = { pierwszy: "i", pierwsza: "i", pierwszego: "i", drugi: "ii", druga: "ii", drugiego: "ii", trzeci: "iii", trzecia: "iii", trzeciego: "iii", czwarty: "iv", czwarta: "iv", czwartego: "iv", piaty: "v", piata: "v", piatego: "v", szosty: "vi", szosta: "vi", siodmy: "vii", osmy: "viii", dziewiaty: "ix", dziesiaty: "x" };
const voxRoman = (t) => t.split(" ").map((w) => VOX_ORD[w] || w).join(" ");
const VOX_FILLER = new Set(["odpowiedz", "odpowiedzi", "to", "jest", "chyba", "moim", "zdaniem", "litera", "literka", "wybieram", "wariant", "opcja", "poprawna", "prawidlowa", "no", "yyy", "eee", "hmm", "mysle", "ze", "na", "pewno", "raczej",
  "answer", "option", "letter", "choice", "the", "is", "it", "its", "i", "think", "my", "um", "uh", "er", "erm", "ok", "okay", "one", "correct"]);
const VOX_LETTER = { a: 0, ay: 0, eh: 0, be: 1, b: 1, bee: 1, ce: 2, c: 2, cie: 2, see: 2, sea: 2, si: 2, de: 3, d: 3, dee: 3, di: 3, e: 4, ef: 5, f: 5, eff: 5 };
const VOX_ORDIDX = { pierwsza: 0, pierwszy: 0, pierwsze: 0, druga: 1, drugi: 1, drugie: 1, trzecia: 2, trzeci: 2, trzecie: 2, czwarta: 3, czwarty: 3, czwarte: 3, piata: 4, szosta: 5,
  first: 0, second: 1, third: 2, fourth: 3, fifth: 4, sixth: 5 };
// liczby słownie (angielski) – „three” = „3”
const VOX_NUM_EN = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
const voxNums = (t) => t.split(" ").map((w) => (/^\d+$/.test(w) && +w <= 20 ? VOX_NUM_EN[+w] : w)).join(" ");

/** Która odpowiedź z listy (litera, „pierwsza”, albo treść odpowiedzi)? null = nie wiadomo. letters=false – bez liter (słowa z ramki). */
function voxPickOption(said, options, letters = true) {
  const t = voxNorm(said);
  if (!t) return null;
  const words = t.split(" ");
  const content = words.filter((w) => !VOX_FILLER.has(w));
  const letterOf = (w) => (!letters ? null : w in VOX_LETTER && VOX_LETTER[w] < options.length ? VOX_LETTER[w] : w in VOX_ORDIDX && VOX_ORDIDX[w] < options.length ? VOX_ORDIDX[w] : null);
  // dokładnie treść odpowiedzi ma pierwszeństwo przed literą (np. odpowiedź „see” w zadaniu z angielskiego)
  const exact = options.findIndex((o) => voxNorm(o) === t || voxNums(voxNorm(o)) === voxNums(t));
  if (exact >= 0) return exact;
  if (content.length <= 2)
    for (const w of content) if (letterOf(w) != null) return letterOf(w);
  // „Odpowiedź A, bo …” – litera zaraz po słowie „odpowiedź” / „litera” / „wybieram”
  const kw = words.findIndex((w) => /^(odpowiedz|odpowiedzi|litera|literka|wybieram|wariant|opcja|answer|option|letter|choice)$/.test(w));
  if (kw >= 0 && words[kw + 1] && letterOf(words[kw + 1]) != null) return letterOf(words[kw + 1]);
  const tr = voxRoman(t);
  // wspólny początek słowa – inna odmiana tego samego wyrazu („nerwy” ≈ „nerwów”)
  const stem = (a, b) => {
    if (a.includes(" ") || b.includes(" ")) return 0;
    let k = 0;
    while (k < a.length && k < b.length && a[k] === b[k]) k++;
    return k >= 4 && k >= Math.min(a.length, b.length) - 2 ? 0.8 : 0;
  };
  // podobne brzmienie pojedynczego słowa (błąd rozpoznawania: „shoes” ≈ „juice”, „nerwy” ≈ „nerwów”)
  const sound = (a, b) => {
    const sk = voxSound(a);
    if (a.includes(" ") || b.includes(" ") || !sk || sk !== voxSound(b)) return 0;
    return sk.length >= 2 || (a.length <= 4 && b.length <= 4) ? 0.75 : 0; // krótkie homofony: „bye” ≈ „by”
  };
  const scores = options.map((o) => {
    const on = voxNorm(o);
    if (!on) return 0;
    if (t === on || tr === on) return 1;
    if (voxHas(t, on) || voxHas(tr, on)) return 0.95;
    if (on.includes(t) && t.length >= 3) return 0.6 + 0.35 * (t.length / on.length);
    return Math.max(voxSim(t, on), voxSim(tr, on), stem(t, on), sound(t, on));
  });
  let best = -1, b1 = 0, b2 = 0;
  scores.forEach((s, k) => {
    if (s > b1) {
      b2 = b1;
      b1 = s;
      best = k;
    } else if (s > b2) b2 = s;
  });
  return b1 >= 0.72 && b1 - b2 >= 0.12 ? best : null;
}

/** Prawda / fałsz (także true / false, yes / no) z odpowiedzi mówionej. null = nie wiadomo. */
function voxPickTruth(said, lang = "pl") {
  const t = voxNorm(said);
  if (!t) return null;
  if (/^(t|tee|tea)$/.test(t)) return true;
  if (lang === "en" && /^(no|nah)\b/.test(t)) return false; // po polsku „no” to wtrącenie („no, prawda”)
  if (/\bnot (true|correct|right)\b|\bisn t (true|right|correct)\b|\bincorrect\b|\bfalse\b|\bwrong\b|\bnope\b|\bthat s not\b/.test(t)) return false;
  if (/\btrue\b|\byes\b|\bright\b|\bcorrect\b|\byeah\b|\byep\b/.test(t)) return true;
  if (/^(f|ef)$/.test(t) || /\b(nieprawda|nieprawdziwe|nieprawdziwy|nieprawdziwa|falsz|falszywe|falszywy|falszywa|bledne|bledny|bledna|zle|nie zgadza)\b/.test(t)) return false;
  if (/^(p|pe)$/.test(t) || /\b(prawda|pravda|prawdziwe|prawdziwy|prawdziwa|tak|zgadza|poprawne|dobrze)\b/.test(t)) return true;
  if (/\bnie\b/.test(t)) return false;
  return null;
}

/** Słowo do luki: z ramki (jeśli jest) albo to, co powiedziało dziecko – z poprawką na błędy rozpoznawania. */
function voxGapText(said, answer, bank) {
  const raw = String(said || "").trim().replace(/[.!?…]+$/, "").trim();
  if (bank && bank.length) {
    const k = voxPickOption(raw, bank, false);
    if (k != null) return bank[k];
  }
  const t = voxNums(voxNorm(raw)), a = voxNums(voxNorm(answer));
  if (t && a) {
    const tr = voxRoman(t);
    const words = t.split(" ").length;
    if (t === a || tr === a || (a.length >= 5 && voxLev(t, a) <= 1)) return answer;
    if ((voxHas(t, a) || voxHas(tr, a)) && words <= a.split(" ").length + 2) return answer;
  }
  return raw;
}

/** Kontekst dla rozpoznawania: treść pytania i odpowiedzi do wyboru (bez poprawnych odpowiedzi). */
function voxPromptFor(q, kind, k) {
  const parts = [q.question];
  if (kind === "abc") parts.push(q.options.join(", "));
  if (kind === "tf") parts.push(q.statements[k].text, (oral ? oral.tl : voxAnswerLang(q, "tf", k)) === "en" ? "True or false?" : "Prawda czy fałsz?");
  if (kind === "match") parts.push(q.left[k], q.right.join(", "));
  if (kind === "gap") parts.push(voxBlank(q.items[k].text), q.bank ? q.bank.join(", ") : "");
  return parts.filter(Boolean).join(". ");
}

// ================== przyciski głosu w trybie „Rozwiąż” ==================
function voiceTaskButton(q, i) {
  if (!vox.prefs.buttons || state.solve.finished) return "";
  return `<button class="vx-say no-print" data-sact="vx-say" data-i="${i}" title="Przeczytaj zadanie na głos"><svg><use href="#i-volume"/></svg></button>`;
}
function voiceMicButton(kind, k) {
  if (!vox.prefs.buttons || state.solve.finished) return "";
  if (kind === "open") return `<div class="vx-open-tools no-print"><button class="btn vx-mic-wide" data-sact="vx-mic" data-kind="open"><svg class="ico"><use href="#i-mic"/></svg> <span>Powiedz odpowiedź</span></button></div>`;
  return `<button class="vx-mic no-print" data-sact="vx-mic" data-kind="${kind}" data-idx="${k}" title="Odpowiedz głosem"><svg><use href="#i-mic"/></svg></button>`;
}

function voxSetBtn(b, mode) {
  b.classList.toggle("rec", mode === "rec");
  b.classList.toggle("busy", mode === "busy");
  const lbl = b.querySelector("span");
  if (lbl) lbl.textContent = mode === "rec" ? "Słucham… (kliknij, aby skończyć)" : mode === "busy" ? "Rozpoznaję…" : "Powiedz odpowiedź";
}

async function voxSolveMic(b, qid) {
  if (b.classList.contains("rec") && vox.rec) return vox.rec.stop();
  if (b.classList.contains("busy")) return;
  await voxRefresh();
  if (!voxSttReady()) return openVoiceSetup("Aby odpowiadać głosem, pobierz raz rozpoznawanie mowy. Działa na tym komputerze, bez internetu.");
  voxHush();
  const q = state.test.questions.find((x) => x.id === qid);
  if (!q) return;
  const kind = b.dataset.kind, k = +b.dataset.idx;
  const field = kind === "open" ? b.closest(".s-q").querySelector("textarea.s-open") : b.closest("li").querySelector("input.s-gap");
  const r = await voxHear(voxPromptFor(q, kind === "open" ? "open" : "gap", k), {
    onState: (s) => voxSetBtn(b, s === "listening" ? "rec" : "busy"),
    onLevel: (lvl) => b.style.setProperty("--lvl", lvl.toFixed(2)),
  }, voxAnswerLang(q, kind === "open" ? "open" : "gap", k));
  voxSetBtn(b, "");
  b.style.removeProperty("--lvl");
  if (!r) return;
  if (r.error) return toast(r.error, !r.silent, 6000);
  if (!field || field.disabled) return;
  if (kind === "open") field.value = (field.value.trim() ? field.value.trimEnd() + " " : "") + r.text;
  else field.value = voxGapText(r.text, q.items[k].answer, q.bank);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.focus();
}

function voxToggleRead(b) {
  if (b.classList.contains("speaking")) return voxHush();
  const q = state.test.questions[+b.dataset.i];
  if (!q) return;
  const p = voxSay(voxTaskText(q, +b.dataset.i));
  vox.reading = b;
  b.classList.add("speaking");
  p.then(() => {
    if (vox.reading === b) {
      b.classList.remove("speaking");
      vox.reading = null;
    }
  });
}

const prevSolveActionVoice = onSolveAction;
onSolveAction = async function (act, qid, b) {
  if (act === "vx-say") return void voxToggleRead(b) || false;
  if (act === "vx-mic") return void voxSolveMic(b, qid) || false;
  return prevSolveActionVoice(act, qid, b);
};

// ================== odpytywanie na głos ==================
let oral = null;

function oralSteps(t) {
  const steps = [];
  t.questions.forEach((q, qi) => {
    const f = fmtOf(q);
    if (f === "abc" || f === "open") steps.push({ qi, q, kind: f, k: 0, first: true });
    if (f === "tf") q.statements.forEach((_, k) => steps.push({ qi, q, kind: "tf", k, first: k === 0 }));
    if (f === "match") q.left.forEach((_, k) => steps.push({ qi, q, kind: "match", k, first: k === 0 }));
    if (f === "gap") q.items.forEach((_, k) => steps.push({ qi, q, kind: "gap", k, first: k === 0 }));
  });
  return steps;
}

function oralLabel(st) {
  if (oral.il === "en") return { abc: "Choose the answer", tf: "True or false?", match: "What matches?", gap: "Fill in the gap", open: "Answer in your own words" }[st.kind];
  return { abc: "Wybierz odpowiedź", tf: "Prawda czy fałsz?", match: "Co pasuje?", gap: "Uzupełnij lukę", open: "Odpowiedz własnymi słowami" }[st.kind];
}
const oralTruth = (v) => VOX_TXT[oral.tl].truth[v ? 0 : 1];
/** Język odpowiedzi w kroku odpytywania (rozpoznawanie, „true” / „prawda”, podpowiedzi). */
const oralLang = (st) => (st.kind === "tf" ? oral.tl : st.kind === "open" ? oral.cl : voxAnswerLang(st.q, st.kind, st.k, oral.cl, oral.tl));
function oralPrompt(st) {
  const q = st.q;
  if (st.kind === "tf") return q.statements[st.k].text;
  if (st.kind === "match") return q.left[st.k];
  if (st.kind === "gap") return q.items[st.k].text;
  return q.question;
}
const oralOptions = (st) => (st.kind === "abc" ? st.q.options : st.kind === "match" ? st.q.right : null);

/** Pytanie do przeczytania: [{ text, lang }] – polecenia w języku poleceń, treść w języku odpowiedzi. */
function oralSpeech(st) {
  const q = st.q, il = oral.il, cl = oral.cl, T = VOX_TXT[il];
  const P = (x, def) => voxParts(voxDot(x), def, cl);
  const C = (list, other) => voxCol(q, list, cl, other);
  const say = (text) => [{ text, lang: il }];
  const intro = st.first && st.kind !== "abc" && st.kind !== "open" ? P(q.question, il) : [];
  if (st.kind === "abc") {
    const ol = C(q.options);
    return voxJoin(P(q.question, il), q.options.map((o, k) => P(`${letter(k)}: ${o}`, ol)));
  }
  if (st.kind === "tf") return voxJoin(st.first ? intro : say(T.tf), P(q.statements[st.k].text, C(q.statements.map((x) => x.text))));
  if (st.kind === "match") {
    const ll = C(q.left), rl = C(q.right, ll);
    return voxJoin(intro, say(T.match), P(q.left[st.k], ll), q.right.map((r, j) => P(`${letter(j)}: ${r}`, rl)));
  }
  if (st.kind === "gap") return voxJoin(intro, st.first && q.bank ? [...say(T.bank), { text: q.bank.join(", ") + ".", lang: C(q.bank) }] : [], say(T.fill), P(q.items[st.k].text, C(q.items.map((x) => x.text))));
  return P(q.question, il);
}

/** Zapisuje odpowiedź w rozwiązaniu (tym samym, co w trybie „Rozwiąż”). Zwraca: true/false = dobrze/źle, null = do oceny. */
function oralApply(st, val) {
  const s = state.solve, q = st.q;
  if (st.kind === "abc") s.answers[q.id] = val;
  else if (st.kind === "open") s.answers[q.id] = val;
  else s.answers[q.id] = { ...(s.answers[q.id] || {}), [st.k]: val };
  if (st.kind === "abc") return val === q.correct;
  if (st.kind === "tf") return val === q.statements[st.k].truth;
  if (st.kind === "match") return val === q.answers[st.k];
  if (st.kind === "gap") return Boolean(normAns(val)) && normAns(val) === normAns(q.items[st.k].answer);
  return null;
}
function oralRight(st) {
  const q = st.q;
  if (st.kind === "abc") return `${letter(q.correct)}. ${q.options[q.correct]}`;
  if (st.kind === "tf") return oralTruth(q.statements[st.k].truth);
  if (st.kind === "match") return `${letter(q.answers[st.k])}. ${q.right[q.answers[st.k]]}`;
  if (st.kind === "gap") return q.items[st.k].answer;
  return "";
}
const oralShown = (st, val) => (st.kind === "abc" || st.kind === "match" ? `${letter(val)}. ${oralOptions(st)[val]}` : st.kind === "tf" ? oralTruth(val) : String(val));

async function startOral() {
  const t = state.test;
  if (!t || !t.questions.length) return toast("Najpierw wygeneruj sprawdzian.", true);
  const s = state.solve;
  if (!s.finished && Object.keys(s.answers).length && !(await window.api.confirm("Zacząć odpytywanie na głos?", "Odpowiedzi zaczęte w trybie „Rozwiąż” zostaną wyczyszczone.", "Zacznij"))) return;
  await voxRefresh();
  if (typeof closeMenus === "function") closeMenus();
  // il – język poleceń (czytanie), cl – język treści i odpowiedzi otwartych, tl – prawda/fałsz (jak litery na kartce);
  // przy zadaniach zamkniętych rozpoznawanie słucha w języku odpowiedzi do wyboru. cl i tl można zmienić na starcie.
  const sl = speechLangs(t);
  oral = { steps: oralSteps(t), pos: 0, phase: "intro", token: 0, name: profileName() || s.name || "", heard: "", note: "", val: null, ok: null, retries: 0, test: t, il: sl.il, cl: sl.cl, tl: tfLetters(t)[0] === "T" ? "en" : "pl" };
  $("#voice-overlay").classList.remove("hidden");
  oralRender();
  if (voxSttReady()) window.api.voiceWarm(vox.prefs.model);
}

function oralBegin() {
  resetSolve();
  const s = state.solve;
  s.name = oral.name.trim();
  s.voice = true;
  s.mode = "voice";
  s.startedAt = Date.now();
  oral.pos = 0;
  oralAsk();
}

function oralSetPhase(phase, extra = {}) {
  Object.assign(oral, { phase, ...extra });
  oral.token++;
  oralRender();
  return oral.token;
}

async function oralAsk() {
  if (!oral) return;
  if (oral.pos >= oral.steps.length) return oralFinish();
  oral.retries = 0;
  const token = oralSetPhase("ask", { heard: "", note: "", val: null, ok: null, typed: "" });
  if (vox.prefs.autoRead) await voxSay(oralSpeech(oral.steps[oral.pos]));
  oralAfterRead(token);
}
function oralAfterRead(token) {
  if (!oral || oral.token !== token) return;
  if (vox.prefs.autoListen && voxSttReady()) oralListen();
  else oralSetPhase("wait");
}

async function oralListen() {
  if (!oral) return;
  voxHush();
  const st = oral.steps[oral.pos];
  const token = oralSetPhase("listen");
  const r = await voxHear(voxPromptFor(st.q, st.kind, st.k), {
    onState: (s) => oral && oral.token === token && s === "thinking" && ((oral.phase = "think"), oralRender()),
    onLevel: (lvl, voiced) => {
      const el = document.getElementById("vx-level");
      if (el) {
        el.style.setProperty("--lvl", lvl.toFixed(2));
        el.classList.toggle("voiced", voiced);
      }
    },
  }, oralLang(st));
  if (!oral || oral.token !== token) return;
  if (!r) return oralSetPhase("wait");
  if (r.error) {
    if (r.setup) return oralSetPhase("wait");
    if (r.silent && oral.retries < 1) {
      oral.retries++;
      const t2 = oralSetPhase("wait", { note: r.error, heard: "" });
      await voxSay([{ text: VOX_TXT[oral.il].notHeard, lang: oral.il }]);
      if (oral && oral.token === t2) oralListen();
      return;
    }
    return oralSetPhase("wait", { note: r.error, heard: "" });
  }
  oralHeard(r.text);
}

/** Rozumie usłyszaną odpowiedź i – jeśli jasna – od razu ją zapisuje. */
async function oralHeard(text) {
  const st = oral.steps[oral.pos];
  if (st.kind === "open") {
    const prev = oral.typed || "";
    oral.typed = (prev.trim() ? prev.trimEnd() + " " : "") + text;
    return oralSetPhase("open", { heard: text, note: "" });
  }
  let val = null;
  if (st.kind === "abc" || st.kind === "match") val = voxPickOption(text, oralOptions(st));
  if (st.kind === "tf") val = voxPickTruth(text, oral.tl);
  if (st.kind === "gap") {
    val = voxGapText(text, st.q.items[st.k].answer, st.q.bank);
    // luka z ramką: słowo spoza ramki to najpewniej błąd rozpoznawania – raz prosimy o powtórzenie
    if (st.q.bank && !st.q.bank.includes(val) && oral.retries < 1) val = null;
  }
  if (val == null || val === "") {
    const en = oralLang(st) === "en", kind = st.kind === "tf" ? "tf" : st.kind === "gap" ? "gap" : "choice";
    const hint = { tf: en ? "Powiedz „true” albo „false”." : "Powiedz „prawda” albo „fałsz”.", gap: st.q.bank ? "Powiedz jedno ze słów z ramki." : en ? "Powiedz brakujące słowo po angielsku." : "Powiedz brakujące słowo.", choice: en ? "Powiedz literę, na przykład „B”, albo całą odpowiedź po angielsku." : "Powiedz literę, na przykład „be”, albo całą odpowiedź." }[kind];
    const token = oralSetPhase("wait", { heard: text, note: `Nie wiem, którą odpowiedź wybierasz. ${hint} Możesz też kliknąć.` });
    if (oral.retries++ < 1 && vox.prefs.autoListen) {
      const T = VOX_TXT[oral.il];
      await voxSay([{ text: `${T.notUnderstood} ${oral.il === "en" || !en ? T.hint[kind] : "Powtórz odpowiedź po angielsku albo ją kliknij."}`, lang: oral.il }]);
      if (oral && oral.token === token) oralListen();
    }
    return;
  }
  oralAnswer(val, text);
}

async function oralAnswer(val, heard = "") {
  if (!oral) return;
  if (vox.rec) vox.rec.cancel();
  voxHush();
  const st = oral.steps[oral.pos];
  const ok = oralApply(st, val);
  if (!vox.prefs.feedback || ok === null) {
    const token = oralSetPhase("saved", { heard, val, ok: null });
    if (ok === null) await voxSay([{ text: VOX_TXT[oral.il].saved, lang: oral.il }]);
    setTimeout(() => oral && oral.token === token && oralNext(), ok === null ? 300 : 900);
    return;
  }
  const token = oralSetPhase("feedback", { heard, val, ok });
  const T = VOX_TXT[oral.il];
  const praise = T.praise[Math.floor(Math.random() * T.praise.length)];
  const al = oralLang(st);
  const full = await voxSay(ok ? [{ text: praise, lang: oral.il }] : voxJoin([{ text: T.wrong, lang: oral.il }], voxParts(voxDot(oralRight(st)), al, al)));
  if (full && oral && oral.token === token && vox.prefs.autoListen && voxSttReady()) setTimeout(() => oral && oral.token === token && oralNext(), ok ? 500 : 1500);
}

function oralNext() {
  if (!oral) return;
  oral.pos++;
  oral.typed = "";
  oralAsk();
}

async function oralFinish() {
  voxHush();
  const s = state.solve;
  s.finished = true;
  s.finishedAt = Date.now();
  s.voice = false;
  oralSetPhase("done");
  try {
    await recordHistory();
  } catch {}
  const tot = solveTotals();
  const open = oral.test.questions.filter((q) => fmtOf(q) === "open").length;
  voxSay([{ text: VOX_TXT[oral.il].end(oral.il === "en" ? String(tot.closed) : plNum(tot.closed), tot.closedMax, open), lang: oral.il }]);
}

async function closeOral(force) {
  if (!oral) return;
  const s = state.solve;
  const answered = Object.keys(s.answers).length;
  if (!force && oral.phase !== "done" && oral.phase !== "intro" && answered) {
    if (!(await window.api.confirm("Przerwać odpytywanie?", "Dotychczasowe odpowiedzi zostaną w trybie „Rozwiąż” – możesz tam dokończyć sprawdzian.", "Przerwij"))) return;
  }
  if (vox.rec) vox.rec.cancel();
  voxHush();
  const wasDone = oral.phase === "done", started = oral.phase !== "intro";
  oral = null;
  $("#voice-overlay").classList.add("hidden");
  $("#voice-overlay").innerHTML = "";
  if (!wasDone && started) {
    s.voice = false;
    s.mode = undefined;
  }
  if (started) {
    showView("test");
    const tab = document.querySelector('.tab[data-view="solve"]');
    if (tab && state.view !== "solve") tab.click();
    else renderPreview();
  }
}

function oralAnswersHtml(st) {
  const phase = oral.phase;
  const locked = phase === "feedback" || phase === "saved";
  const rightIdx = (x) => (x.kind === "abc" ? x.q.correct : x.kind === "match" ? x.q.answers[x.k] : null);
  const cls = (k) => (locked && oral.val === k ? (oral.ok === false ? "bad" : "ok") : "") + (locked && oral.ok === false && rightIdx(st) === k ? " right" : "");
  if (st.kind === "abc" || st.kind === "match")
    return `<div class="vx-opts">${oralOptions(st).map((o, k) => `<button class="vx-opt ${cls(k)}" data-vx="pick" data-k="${k}" ${locked ? "disabled" : ""}><span class="vx-l">${letter(k)}</span><span>${esc(o)}</span></button>`).join("")}</div>`;
  if (st.kind === "tf") {
    const c = (v) => (locked && oral.val === v ? (oral.ok === false ? "bad" : "ok") : "") + (locked && oral.ok === false && st.q.statements[st.k].truth === v ? " right" : "");
    const en = oral.tl === "en";
    return `<div class="vx-opts tf"><button class="vx-opt ${c(true)}" data-vx="tf" data-v="1" ${locked ? "disabled" : ""}><span class="vx-l">${en ? "T" : "P"}</span><span>${en ? "True" : "Prawda"}</span></button><button class="vx-opt ${c(false)}" data-vx="tf" data-v="0" ${locked ? "disabled" : ""}><span class="vx-l">F</span><span>${en ? "False" : "Fałsz"}</span></button></div>`;
  }
  if (st.kind === "gap") {
    const g = st.q.items[st.k];
    const parts = String(g.text).split(BLANK);
    const shown = locked ? oral.val : oral.typed || "";
    return `${st.q.bank ? `<div class="vx-bank">${st.q.bank.map((w) => `<button data-vx="word" data-w="${esc(w)}" ${locked ? "disabled" : ""}>${esc(w)}</button>`).join("")}</div>` : ""}
      <div class="vx-gapline">${esc(parts[0])}<input id="vx-gap" class="vx-gap ${locked ? (oral.ok ? "ok" : "bad") : ""}" value="${esc(shown)}" ${locked ? "disabled" : ""} autocomplete="off" spellcheck="false" placeholder="…" />${esc(parts.slice(1).join(" "))}</div>
      ${locked ? "" : `<div class="vx-row"><button class="btn" data-vx="gap-ok">Zatwierdź</button></div>`}`;
  }
  return `<textarea id="vx-open" class="vx-open" rows="4" placeholder="Tu pojawi się Twoja odpowiedź – możesz ją też wpisać albo poprawić.">${esc(oral.typed || "")}</textarea>
    <div class="vx-row">${voxSttReady() ? `<button class="btn" data-vx="listen"><svg class="ico"><use href="#i-mic"/></svg> ${oral.typed ? "Dopowiedz" : "Powiedz odpowiedź"}</button>` : ""}${oral.typed ? `<button class="btn ghost" data-vx="open-clear">Wyczyść</button>` : ""}<span style="flex:1"></span><button class="btn primary" data-vx="open-ok" ${oral.typed && oral.typed.trim() ? "" : "disabled"}>Zatwierdź odpowiedź</button></div>`;
}

function oralStatusHtml(st) {
  const p = oral.phase;
  const canListen = voxSttReady();
  if (p === "ask") return `<div class="vx-status"><span class="vx-wave"><i></i><i></i><i></i><i></i></span><span>Czytam pytanie…</span><button class="btn ghost" data-vx="skip-read">${canListen && vox.prefs.autoListen ? "Odpowiem od razu" : "Przestań czytać"}</button></div>`;
  if (p === "listen") return `<div class="vx-status listen"><button class="vx-micbig" id="vx-level" data-vx="stop" title="Gotowe – kliknij, gdy skończysz mówić"><svg><use href="#i-mic"/></svg></button><span><b>Słucham…</b> Mów teraz. Skończę sam po chwili ciszy.</span><button class="btn" data-vx="stop">Gotowe</button></div>`;
  if (p === "think") return `<div class="vx-status"><span class="spinner"></span><span>Rozpoznaję odpowiedź…</span></div>`;
  if (p === "feedback") {
    const ok = oral.ok;
    return `<div class="vx-fb ${ok ? "ok" : "bad"}"><svg><use href="#${ok ? "i-check-circle" : "i-alert"}"/></svg><div><b>${ok ? "Dobrze!" : "Niestety nie."}</b>${oral.heard ? `<div class="muted small">Usłyszałem: „${esc(oral.heard)}”</div>` : ""}${ok ? "" : `<div>Poprawna odpowiedź: <b>${esc(oralRight(st))}</b></div>`}</div><span style="flex:1"></span><button class="btn primary" data-vx="next">${oral.pos >= oral.steps.length - 1 ? "Zakończ" : "Dalej"} <kbd>Enter</kbd></button></div>`;
  }
  if (p === "saved") return `<div class="vx-fb neutral"><svg><use href="#i-check"/></svg><div><b>Zapisano:</b> ${esc(oralShown(st, oral.val))}</div></div>`;
  if (p === "open") return `<div class="vx-status"><svg class="ico"><use href="#i-check"/></svg><span>Rozpoznana odpowiedź jest w polu powyżej. Popraw ją, jeśli trzeba, i zatwierdź – albo dopowiedz.</span></div>`;
  // wait
  return `<div class="vx-status wait">${oral.note ? `<span class="vx-note">${oral.heard ? `Usłyszałem: „${esc(oral.heard)}”. ` : ""}${esc(oral.note)}</span>` : `<span>${canListen ? "Kliknij mikrofon i powiedz odpowiedź – albo kliknij ją." : st.kind === "open" ? "Wpisz odpowiedź i zatwierdź." : "Kliknij odpowiedź."}</span>`}
    ${canListen && st.kind !== "open" ? `<button class="btn primary" data-vx="listen"><svg class="ico"><use href="#i-mic"/></svg> Mów</button>` : ""}</div>`;
}

function oralRender() {
  const el = $("#voice-overlay");
  if (!oral) return;
  const t = oral.test;
  const head = (prog) => `<div class="st-top"><div class="st-title"><svg><use href="#i-mic"/></svg> Odpytywanie na głos · ${esc(t.title)}</div>${prog}<button class="icon-btn st-x" data-vx="close" title="Zakończ (Esc)"><svg><use href="#i-x"/></svg></button></div>`;
  if (oral.phase === "intro") {
    const ready = voxSttReady();
    const n = oral.steps.length;
    const needPl = oral.il === "pl", needEn = oral.il === "en" || oral.cl === "en";
    const missing = [needPl && !voxPlVoices().length ? "polskiego" : "", needEn && !voxEnVoices().length ? "angielskiego" : ""].filter(Boolean).join(" ani ");
    el.innerHTML = `${head("")}<div class="st-stage"><div class="vx-intro">
      <div class="vx-ico"><svg><use href="#i-mic"/></svg></div>
      <h2>Odpytywanie na głos</h2>
      <p class="muted">${t.questions.length} ${plural(t.questions.length, "zadanie", "zadania", "zadań")}${n !== t.questions.length ? ` – razem ${n} ${plural(n, "pytanie", "pytania", "pytań")} (zdania prawda/fałsz, pary i luki są osobno)` : ""}. Program czyta każde pytanie, a dziecko odpowiada na głos – albo klika odpowiedź. Wynik trafi do historii jak zwykły sprawdzian.</p>
      <label class="field-label" for="vx-name">Imię</label>
      <input type="text" id="vx-name" value="${esc(oral.name)}" placeholder="imię dziecka" maxlength="40" />
      <label class="field-label vx-lang-label">Dziecko odpowiada</label>
      <div class="segmented vx-lang"><button data-vx="lang" data-lang="pl" class="${oral.cl === "pl" ? "active" : ""}">po polsku</button><button data-vx="lang" data-lang="en" class="${oral.cl === "en" ? "active" : ""}">po angielsku</button></div>
      <div class="vx-toggles">
        <label class="check"><input type="checkbox" data-vxp="autoRead" ${vox.prefs.autoRead ? "checked" : ""} /> <span><b>Czytaj pytania na głos</b>${missing ? ` <span class="warn-text">– brak ${missing} głosu w Windows (Ustawienia głosu)</span>` : ""}</span></label>
        <label class="check ${ready ? "" : "off"}"><input type="checkbox" data-vxp="autoListen" ${vox.prefs.autoListen && ready ? "checked" : ""} ${ready ? "" : "disabled"} /> <span><b>Słuchaj odpowiedzi</b> – mikrofon włącza się sam po przeczytaniu pytania</span></label>
        <label class="check"><input type="checkbox" data-vxp="feedback" ${vox.prefs.feedback ? "checked" : ""} /> <span><b>Mów od razu, czy dobrze</b> – wyłącz, żeby było jak na prawdziwym sprawdzianie</span></label>
      </div>
      ${ready ? "" : `<div class="vx-setup-note"><svg><use href="#i-alert"/></svg><div><b>Odpowiedzi mówione wymagają pobrania rozpoznawania mowy</b> (raz, ok. ${voxMb((vox.st ? vox.st.sizes.bin : 0) + (vox.st ? vox.st.sizes[vox.prefs.model] : 0))} MB). Działa na tym komputerze – nagrania nie trafiają do internetu. Bez tego dziecko odpowiada klikając.<div><button class="btn" data-vx="setup">Pobierz rozpoznawanie mowy</button></div></div></div>`}
      <div class="vx-row center"><button class="btn ghost" data-vx="setup">Ustawienia głosu</button><button class="btn primary cta" data-vx="begin">Zaczynamy</button></div>
    </div></div>`;
    setTimeout(() => $("#vx-name") && $("#vx-name").focus(), 30);
    return;
  }
  if (oral.phase === "done") {
    const tot = solveTotals();
    const open = t.questions.filter((q) => fmtOf(q) === "open").length;
    const pct = tot.closedMax ? tot.closed / tot.closedMax : 0;
    el.innerHTML = `${head("")}<div class="st-stage"><div class="st-done">
      <div class="done-ico"><svg><use href="#i-trophy"/></svg></div>
      <h2>${pct >= 0.9 ? "Znakomicie!" : pct >= 0.6 ? "Dobra robota!" : "Koniec odpytywania"}</h2>
      <div class="st-sum"><div><b>${plNum(tot.closed)} / ${tot.closedMax}</b><span>pkt za zadania zamknięte</span></div><div><b>${Math.round(pct * 100)}%</b><span>poprawnie</span></div><div><b>${open || "–"}</b><span>${open ? "otwarte – oceni rodzic" : "zadań otwartych"}</span></div></div>
      <p class="muted">Wynik jest w historii. Na kartce w trybie „Rozwiąż” zobaczysz każdą odpowiedź, a po podaniu hasła rodzica – ocenisz zadania otwarte (także z podpowiedzią AI).</p>
      <div class="st-actions"><button class="btn" data-vx="again">Jeszcze raz</button><button class="btn primary" data-vx="results">Zobacz wyniki na kartce</button></div></div></div>`;
    return;
  }
  const st = oral.steps[oral.pos];
  const prog = `<div class="st-prog">${oral.pos + 1} / ${oral.steps.length}</div>`;
  const figs = st.first && st.q.figures && st.q.figures[0] ? `<img class="vx-fig" src="${st.q.figures[0].cropUrl}" alt="" />` : "";
  const qhead = st.kind !== "abc" && st.kind !== "open" ? `<div class="vx-qhead">${esc(st.q.question)}</div>` : "";
  el.innerHTML = `${head(prog)}
    <div class="st-bar"><div style="width:${(oral.pos / oral.steps.length) * 100}%"></div></div>
    <div class="vx-stage">
      <div class="vx-card">
        <div class="vx-label">Zadanie ${st.qi + 1}${st.kind === "tf" || st.kind === "match" || st.kind === "gap" ? `.${st.k + 1}` : ""} · ${oralLabel(st)}</div>
        ${qhead}
        ${st.kind === "gap" ? "" : `<div class="vx-prompt">${esc(oralPrompt(st))}</div>`}
        ${figs}
        ${oralAnswersHtml(st)}
      </div>
      ${oralStatusHtml(st)}
      <div class="vx-foot">
        <button class="btn ghost" data-vx="repeat"><svg class="ico"><use href="#i-volume"/></svg> Przeczytaj jeszcze raz</button>
        <span class="muted small">Skróty: litery A–D, ${oral.tl === "en" ? "T/F" : "P/F"} · Enter – dalej · Esc – zakończ</span>
        ${oral.phase === "feedback" || oral.phase === "saved" ? "" : `<button class="btn ghost" data-vx="skip">Pomiń</button>`}
      </div>
    </div>`;
  if (oral.phase === "open" || (oral.phase === "wait" && st.kind === "open")) setTimeout(() => $("#vx-open") && $("#vx-open").focus(), 30);
}

$("#voice-overlay").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-vx]");
  if (!b || b.disabled || !oral) return;
  const a = b.dataset.vx;
  const st = oral.steps[oral.pos];
  if (a === "close") return closeOral();
  if (a === "setup") return openVoiceSetup();
  if (a === "lang") {
    oral.cl = oral.tl = b.dataset.lang === "en" ? "en" : "pl";
    return oralRender();
  }
  if (a === "begin") {
    oral.name = ($("#vx-name") && $("#vx-name").value) || "";
    return oralBegin();
  }
  if (a === "results") return closeOral(true);
  if (a === "again") {
    oral.phase = "intro";
    oral.pos = 0;
    return oralRender();
  }
  if (a === "repeat") {
    if (vox.rec) vox.rec.cancel();
    const token = oralSetPhase(oral.phase === "feedback" || oral.phase === "saved" ? oral.phase : "ask");
    await voxSay(oralSpeech(st));
    if (oral && oral.token === token && oral.phase === "ask") oralAfterRead(token);
    return;
  }
  if (a === "skip-read") {
    voxHush();
    return oralAfterRead(oral.token);
  }
  if (a === "listen") return oralListen();
  if (a === "stop") return vox.rec && vox.rec.stop();
  if (a === "skip") {
    if (vox.rec) vox.rec.cancel();
    voxHush();
    return oralNext();
  }
  if (a === "next") return oralNext();
  if (a === "pick") return oralAnswer(+b.dataset.k);
  if (a === "tf") return oralAnswer(b.dataset.v === "1");
  if (a === "word") {
    const inp = $("#vx-gap");
    if (inp) inp.value = b.dataset.w;
    return oralAnswer(b.dataset.w);
  }
  if (a === "gap-ok") {
    const v = ($("#vx-gap") && $("#vx-gap").value.trim()) || "";
    if (!v) return;
    return oralAnswer(voxGapText(v, st.q.items[st.k].answer, st.q.bank));
  }
  if (a === "open-clear") {
    oral.typed = "";
    return oralSetPhase("wait");
  }
  if (a === "open-ok") {
    const v = (($("#vx-open") && $("#vx-open").value) || oral.typed || "").trim();
    if (v) oralAnswer(v);
  }
});
$("#voice-overlay").addEventListener("input", (e) => {
  if (!oral) return;
  if (e.target.id === "vx-open") {
    oral.typed = e.target.value;
    const ok = document.querySelector('[data-vx="open-ok"]');
    if (ok) ok.disabled = !oral.typed.trim();
  }
  if (e.target.id === "vx-gap") oral.typed = e.target.value;
  if (e.target.id === "vx-name") oral.name = e.target.value;
});
$("#voice-overlay").addEventListener("change", (e) => {
  const k = e.target.dataset && e.target.dataset.vxp;
  if (!k) return;
  vox.prefs[k] = e.target.checked;
  voxSave();
});
document.addEventListener("keydown", (e) => {
  if (!oral || $("#voice-overlay").classList.contains("hidden") || !$("#modal-voice").classList.contains("hidden")) return;
  if (e.key === "Escape") return void closeOral();
  const typing = e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
  if (oral.phase === "intro") return void (e.key === "Enter" && document.querySelector('[data-vx="begin"]').click());
  if (oral.phase === "done") return;
  const st = oral.steps[oral.pos];
  if (e.key === "Enter") {
    if (oral.phase === "feedback") return void oralNext();
    if (oral.phase === "listen") return void (vox.rec && vox.rec.stop());
    if (typing && e.target.id === "vx-gap") return void document.querySelector('[data-vx="gap-ok"]').click();
    if (typing && e.target.id === "vx-open" && !e.shiftKey) {
      e.preventDefault();
      return void document.querySelector('[data-vx="open-ok"]').click();
    }
    return;
  }
  if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
  const locked = oral.phase === "feedback" || oral.phase === "saved" || oral.phase === "think";
  if (locked) return;
  const key = e.key.toLowerCase();
  if (st.kind === "tf" && (key === "p" || key === "t" || key === "f")) return void oralAnswer(key !== "f");
  const opts = oralOptions(st);
  const k = "abcdef".indexOf(key) >= 0 ? "abcdef".indexOf(key) : "123456".indexOf(key);
  if (opts && k >= 0 && k < opts.length) oralAnswer(k);
});

// ================== ustawienia głosu ==================
let voxTest = null; // próba mikrofonu w ustawieniach

async function openVoiceSetup(reason) {
  await voxRefresh();
  vox.setupReason = reason || "";
  $("#modal-voice").classList.remove("hidden");
  renderVoiceSetup();
}
function closeVoiceSetup() {
  if (vox.rec) vox.rec.cancel();
  voxHush();
  voxTest = null;
  $("#modal-voice").classList.add("hidden");
  if (oral) oralRender();
}

function renderVoiceSetup() {
  const st = vox.st || { bin: false, models: {}, sizes: {} };
  const pl = voxPlVoices();
  const all = pl.length ? pl : voxVoices();
  const cur = voxPickVoice();
  const en = voxEnVoices();
  const curEn = voxPickVoice("en");
  const vname = (v) => esc(v.name.replace(/^Microsoft\s+/, "").replace(/\s*-\s*(Polish|English).*$/i, "") + (/en[-_]GB/i.test(v.lang) ? " (brytyjski)" : /en[-_]US/i.test(v.lang) ? " (amerykański)" : "")) + (v.localService ? "" : " (internet)");
  const ready = voxSttReady();
  const dl = vox.dl;
  const pct = dl && dl.total ? Math.round((dl.got / dl.total) * 100) : 0;
  const need = (k) => (st.bin ? 0 : st.sizes.bin || 0) + (st.models[k] ? 0 : st.sizes[k] || 0);
  const modelRow = (k, title, desc) => `<label class="vx-model ${vox.prefs.model === k ? "on" : ""}"><input type="radio" name="vx-model" value="${k}" ${vox.prefs.model === k ? "checked" : ""} ${st.downloading ? "disabled" : ""} />
    <span><b>${title}</b> ${st.models[k] ? `<span class="badge ok">pobrany</span>` : `<span class="muted">${voxMb(st.sizes[k])} MB</span>`}<small>${desc}</small></span></label>`;
  $("#voice-body").innerHTML = `
    ${vox.setupReason ? `<p class="vx-reason">${esc(vox.setupReason)}</p>` : ""}
    <section class="vx-sec">
      <h3><svg class="ico"><use href="#i-volume"/></svg> Czytanie na głos</h3>
      ${pl.length && en.length ? "" : `<div class="vx-setup-note"><svg><use href="#i-alert"/></svg><div>W Windows nie ma ${!pl.length && !en.length ? "polskiego ani angielskiego" : !pl.length ? "polskiego" : "angielskiego"} głosu. Dodasz go w Ustawieniach Windows: <b>Czas i język → Mowa → Dodaj głosy → ${!pl.length ? "Polski" : "English (United States)"}</b>, a potem uruchom program ponownie.</div></div>`}
      <div class="vx-grid">
        <label class="field-label" for="vx-voice">Polski</label>
        <select id="vx-voice" class="select">${all.map((v) => `<option value="${esc(v.name)}" ${cur && cur.name === v.name ? "selected" : ""}>${vname(v)}</option>`).join("") || `<option>brak głosów</option>`}</select>
        <label class="field-label" for="vx-voice-en">Angielski</label>
        <div class="vx-rate"><select id="vx-voice-en" class="select">${en.map((v) => `<option value="${esc(v.name)}" ${curEn && curEn.name === v.name ? "selected" : ""}>${vname(v)}</option>`).join("") || `<option>brak głosów</option>`}</select><button class="btn" id="btn-vx-hear-en"><svg class="ico"><use href="#i-volume"/></svg> Posłuchaj</button></div>
        <label class="field-label" for="vx-rate">Tempo</label>
        <div class="vx-rate"><input type="range" id="vx-rate" min="0.7" max="1.4" step="0.1" value="${vox.prefs.rate}" /><span id="vx-rate-val">${plNum(Number(vox.prefs.rate).toFixed(1))}×</span><button class="btn" id="btn-vx-hear"><svg class="ico"><use href="#i-volume"/></svg> Posłuchaj</button></div>
      </div>
    </section>
    <section class="vx-sec">
      <h3><svg class="ico"><use href="#i-mic"/></svg> Odpowiedzi mówione</h3>
      <p class="muted small">Rozpoznawanie mowy działa na tym komputerze (whisper.cpp) – także bez internetu. Nagrania nie są zapisywane ani nigdzie wysyłane. Jeśli program często źle rozumie dziecko, wybierz model „Dokładny”.</p>
      <div class="vx-models">
        ${modelRow("base", "Szybki (zalecany)", "ok. 1–2 s na odpowiedź · dobrze rozumie odpowiedzi na pytania")}
        ${modelRow("small", "Dokładny", "dla trudniejszej wymowy i dłuższych wypowiedzi · ok. 5 s na odpowiedź (na szybszym komputerze mniej)")}
      </div>
      ${
        st.downloading || dl
          ? `<div class="vx-dl"><div class="vx-dlbar"><div style="width:${pct}%"></div></div><span>${dl && dl.phase === "program" ? "Pobieram program" : "Pobieram model mowy"}… ${pct}% (${voxMb(dl ? dl.got : 0)} z ${voxMb(dl ? dl.total : 0)} MB)</span><button class="btn ghost" id="btn-vx-cancel">Przerwij</button></div>`
          : ready
            ? `<div class="vx-ready"><span class="vx-okdot"></span><b>Gotowe do użycia.</b><span style="flex:1"></span><button class="btn" id="btn-vx-test"><svg class="ico"><use href="#i-mic"/></svg> Sprawdź mikrofon</button></div>
               <div id="vx-test" class="vx-test ${voxTest ? "" : "hidden"}">${voxTest ? voxTestHtml() : ""}</div>`
            : `<div class="vx-ready"><span class="muted">Pobranie: ok. ${voxMb(need(vox.prefs.model))} MB, jednorazowo.</span><span style="flex:1"></span><button class="btn primary" id="btn-vx-download">Pobierz (${voxMb(need(vox.prefs.model))} MB)</button></div>`
      }
      ${vox.dlError ? `<div class="error-text">${esc(vox.dlError)}</div>` : ""}
      ${st.bin || Object.values(st.models || {}).some(Boolean) ? `<button class="link-btn" id="btn-vx-remove">Usuń pobrane pliki rozpoznawania mowy</button>` : ""}
    </section>
    <label class="check vx-check"><input type="checkbox" id="vx-buttons" ${vox.prefs.buttons ? "checked" : ""} /> <span>Przyciski <b>czytania i mikrofonu</b> przy zadaniach w trybie „Rozwiąż”</span></label>
    <p class="muted small vx-credits">Program: whisper.cpp (ggml-org, licencja MIT) pobierany z GitHuba · model mowy: Whisper (OpenAI, licencja MIT) z Hugging Face. Pliki są sprawdzane sumą kontrolną SHA-256.</p>`;
}

function voxTestHtml() {
  const t = voxTest;
  if (t.state === "listen") return `<div class="vx-status listen"><span class="vx-micbig small" id="vx-level"><svg><use href="#i-mic"/></svg></span><span>Powiedz coś, np. <b>„Fotosynteza zachodzi w liściach”</b>.</span><button class="btn" id="btn-vx-test-stop">Gotowe</button></div>`;
  if (t.state === "think") return `<div class="vx-status"><span class="spinner"></span><span>Rozpoznaję…</span></div>`;
  if (t.error) return `<div class="error-text">${esc(t.error)}</div>`;
  return `<div class="vx-heard">Usłyszałem: <b>„${esc(t.text)}”</b> <span class="muted small">(${plNum((t.ms / 1000).toFixed(1))} s)</span></div>`;
}

async function voxRunTest() {
  voxHush();
  voxTest = { state: "listen" };
  renderVoiceSetup();
  const r = await voxHear("", {
    onState: (s) => {
      if (!voxTest) return;
      voxTest.state = s === "thinking" ? "think" : "listen";
      const box = $("#vx-test");
      if (box) box.innerHTML = voxTestHtml();
    },
    onLevel: (lvl, voiced) => {
      const el = document.getElementById("vx-level");
      if (el) {
        el.style.setProperty("--lvl", lvl.toFixed(2));
        el.classList.toggle("voiced", voiced);
      }
    },
  });
  if (!voxTest) return;
  voxTest = r ? { state: "done", ...r } : null;
  if (!$("#modal-voice").classList.contains("hidden")) renderVoiceSetup();
}

$("#modal-voice").addEventListener("click", async (e) => {
  const id = e.target.closest("button") && e.target.closest("button").id;
  if (id === "btn-voice-close") return closeVoiceSetup();
  if (id === "btn-vx-hear-en") return void voxSay([{ text: "Hello! Task one. True or false? Tom goes to school by bus.", lang: "en" }]);
  if (id === "btn-vx-hear") return void voxSay("Dzień dobry! Tak brzmi czytanie pytań na głos. Zadanie pierwsze: jak nazywa się proces, w którym rośliny wytwarzają glukozę?");
  if (id === "btn-vx-test") return voxRunTest();
  if (id === "btn-vx-test-stop") return vox.rec && vox.rec.stop();
  if (id === "btn-vx-cancel") return window.api.voiceCancel();
  if (id === "btn-vx-download") {
    vox.dlError = "";
    vox.dl = { got: 0, total: 1, phase: vox.st && vox.st.bin ? "model" : "program" };
    renderVoiceSetup();
    const r = await window.api.voiceDownload(vox.prefs.model);
    vox.dl = null;
    if (!r.ok && !r.canceled) vox.dlError = r.error;
    await voxRefresh();
    if (r.ok) {
      vox.prefs.autoListen = true;
      voxSave();
      toast("Rozpoznawanie mowy jest gotowe.");
    }
    if (!$("#modal-voice").classList.contains("hidden")) renderVoiceSetup();
    return;
  }
  if (id === "btn-vx-remove") {
    if (!(await window.api.confirm("Usunąć pobrane pliki?", "Rozpoznawanie mowy przestanie działać, dopóki nie pobierzesz go ponownie.", "Usuń"))) return;
    vox.st = await window.api.voiceRemove();
    voxTest = null;
    return renderVoiceSetup();
  }
});
$("#modal-voice").addEventListener("change", async (e) => {
  const el = e.target;
  if (el.id === "vx-voice") {
    vox.prefs.voiceName = el.value;
    voxSave();
    voxSay("Tak brzmi ten głos.");
  }
  if (el.id === "vx-voice-en") {
    vox.prefs.voiceNameEn = el.value;
    voxSave();
    voxSay([{ text: "This is how this voice sounds.", lang: "en" }]);
  }
  if (el.id === "vx-rate") {
    vox.prefs.rate = Number(el.value) || 1;
    voxSave();
  }
  if (el.name === "vx-model") {
    vox.prefs.model = el.value;
    voxSave();
    voxTest = null;
    renderVoiceSetup();
  }
  if (el.id === "vx-buttons") {
    vox.prefs.buttons = el.checked;
    voxSave();
    if (state.test && state.view === "solve") renderSolveKeepScroll();
  }
});
$("#modal-voice").addEventListener("input", (e) => {
  if (e.target.id === "vx-rate") $("#vx-rate-val").textContent = plNum(Number(e.target.value).toFixed(1)) + "×";
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#modal-voice").classList.contains("hidden")) closeVoiceSetup();
});
window.api.onVoiceProgress((p) => {
  vox.dl = p.phase === "gotowe" ? null : p;
  if ($("#modal-voice").classList.contains("hidden")) return;
  const bar = document.querySelector(".vx-dlbar > div");
  if (bar && vox.dl) {
    const pct = vox.dl.total ? Math.round((vox.dl.got / vox.dl.total) * 100) : 0;
    bar.style.width = pct + "%";
    bar.parentElement.nextElementSibling.textContent = `${vox.dl.phase === "program" ? "Pobieram program" : "Pobieram model mowy"}… ${pct}% (${voxMb(vox.dl.got)} z ${voxMb(vox.dl.total)} MB)`;
  } else renderVoiceSetup();
});

// ================== menu ==================
const prevMenuExtraVoice = onMenuExtra;
onMenuExtra = function (action, arg) {
  if (action === "voice") return startOral();
  if (action === "voiceSetup") return openVoiceSetup();
  return prevMenuExtraVoice(action, arg);
};

// ================== start ==================
(async () => {
  try {
    Object.assign(vox.prefs, (await window.api.storeGet("voice")) || {});
  } catch {}
  if (!["small", "base"].includes(vox.prefs.model)) vox.prefs.model = "base";
  await voxRefresh();
  try {
    speechSynthesis.getVoices();
    speechSynthesis.addEventListener("voiceschanged", () => !$("#modal-voice").classList.contains("hidden") && renderVoiceSetup());
  } catch {}
})();
