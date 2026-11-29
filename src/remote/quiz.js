/* Quiz-gra – wspólny silnik dla programu na komputerze i strony na tablecie.
   Pytania po kolei, na czas; szybka odpowiedź = więcej punktów, seria poprawnych odpowiedzi mnoży punkty.
   W Node (serwer tabletu) używane są tylko funkcje sprawdzania i punktacji – poprawne odpowiedzi nie trafiają na tablet. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.QuizGame = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const norm = (s) =>
    String(s == null ? "" : s)
      .toLowerCase()
      .replace(/[.,;:!?„”"'()«»–-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  /** Odległość edycyjna – literówka w dłuższym słowie nie odbiera punktów. */
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 1) return 2;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }

  function isCorrect(item, ans) {
    if (ans == null) return false;
    if (item.kind === "type") {
      const a = norm(ans), b = norm(item.answer);
      return Boolean(a) && (a === b || (b.length >= 5 && lev(a, b) <= 1));
    }
    return ans === item.answer;
  }

  const multiplier = (streak) => (streak >= 5 ? 2 : streak >= 3 ? 1.5 : 1);
  function points(ms, limitMs, streak) {
    const speed = Math.max(0, Math.min(1, 1 - ms / limitMs));
    return Math.round(((500 + 500 * speed) * multiplier(streak)) / 10) * 10;
  }

  /** Licznik gry jednego gracza (na komputerze albo po stronie serwera dla każdego tabletu). */
  function tally(items) {
    const st = { points: 0, correct: 0, answered: 0, total: items.length, streak: 0, best: 0, results: {}, startedAt: Date.now(), finishedAt: 0 };
    return {
      state: st,
      answer(i, ans, ms) {
        const it = items[i];
        if (!it) return null;
        if (st.results[i]) return st.results[i]; // druga odpowiedź na to samo pytanie się nie liczy
        const limit = (it.limit || 20) * 1000;
        ms = Number(ms);
        const late = !Number.isFinite(ms) || ms < 0 || ms > limit + 1500;
        const correct = !late && isCorrect(it, ans);
        st.streak = correct ? st.streak + 1 : 0;
        st.best = Math.max(st.best, st.streak);
        const pts = correct ? points(Math.min(ms, limit), limit, st.streak) : 0;
        st.points += pts;
        st.answered++;
        if (correct) st.correct++;
        if (st.answered >= st.total) st.finishedAt = Date.now();
        return (st.results[i] = { correct, points: pts, total: st.points, streak: st.streak, multiplier: multiplier(st.streak), answer: it.answer, answerText: it.answerText, timeout: ans == null || late });
      },
      summary() {
        return {
          points: st.points,
          correct: st.correct,
          answered: st.answered,
          total: st.total,
          best: st.best,
          seconds: Math.round(((st.finishedAt || Date.now()) - st.startedAt) / 1000),
          results: Object.fromEntries(Object.entries(st.results).map(([k, r]) => [k, r.correct])),
        };
      },
    };
  }

  // ------------------------------------------------------------------ interfejs (tylko w przeglądarce)
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return el;
  }

  const LETTERS = "ABCD";
  // ikony liniowe (strona tabletu nie ma zestawu ikon programu)
  const PATHS = {
    volume: "M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13",
    mute: "M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6",
    x: "M6 6l12 12M18 6 6 18",
    flame: "M12 22a7 7 0 0 0 7-7c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-2 2-5 5-5 8a7 7 0 0 0 7 7z",
    bolt: "M13 2 4 14h7l-1 8 9-12h-7z",
    clock: "M12 4a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5l3 2",
    game: "M7 7h10a5 5 0 0 1 0 11H7A5 5 0 0 1 7 7zM7 11v3M5.5 12.5h3M16 11.5h.01M18 13.8h.01",
    star: "m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z",
    trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8",
    read: "M4 5h16v10H9l-5 4zM8 9h8M8 12h5",
  };
  function icon(name, cls) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "qz-ic" + (cls ? " " + cls : ""));
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", PATHS[name]);
    svg.append(path);
    return svg;
  }
  const fmt = (n) => Number(n || 0).toLocaleString("pl-PL");
  const dot = (s) => {
    s = String(s == null ? "" : s).trim();
    return !s ? "" : /[.?!:…]$/.test(s) ? s : s + ".";
  };

  // ---- język fragmentów tekstu (polski / angielski) – żeby czytał właściwy głos
  const PL_W = new Set("w z na się nie jest są że co jak czy oraz od po za dla ten ta te tego który która które słowo słowa zdanie zdania wybierz uzupełnij odpowiedź odpowiedz połącz oceń zaznacz wpisz napisz przetłumacz popraw jaki jaka jakie gdzie kiedy dlaczego ile ma mają był była prawda fałsz luka zadanie poprawną poprawne poprawny formę wyrazy ramki znaczy znaczenie".split(" "));
  const EN_W = new Set("the an is are was were be of and in at for with you he she it we they my your his her our their this that these those what where when why how who which does did don't doesn't have has had can can't will would not yes there here from by about every some any true false goes like likes i'm it's she's he's isn't aren't usually always never".split(" "));
  // kształt słowa: cechy typowo angielskie (+) i typowo polskie (–) – dla pojedynczych słów bez polskich znaków
  const SHAPE = [
    [/[qvx]/, 1.5], [/th/, 1.5], [/sh/, 1], [/ck/, 1.2], [/(ee|oo|ea|oa|ai|ou)/, 1], [/au/, 0.5], [/ow$/, 1], [/ing$/, 2], [/(tion|sion)s?$/, 2],
    [/ght/, 2], [/^wh/, 2], [/(ff|ss|tt|pp|bb|gg|dd|ll|rr|mm)/, 1], [/[aeo]y/, 1.2], [/(ous|ful|less|ness|able|ive|ize|ise|ly)$/, 1], [/ment$/, 0.6],
    [/([aeiou]|n)ce$/, 1.2], [/er$/, 0.5], [/[^aeiouy]e$/, 0.6], [/[^s]s$/, 0.6], [/'(s|t|re|ve|ll|d|m)$/, 3],
    [/(sz|cz|rz|dz)/, -1.6], [/(ych|ymi|ami|owi|ego|emu|nie|cie|dzie|ii)$/, -1.6], [/[aeiouy]j/, -1.5], [/w[bcdfgjkptz]/, -1.2],
    [/^(prze|przy|roz)/, -1.5], [/[^aeiou]i$/, -0.8],
  ];
  /** Punkty języka: > 0 – angielski, < 0 – polski (polskie znaki, słowa funkcyjne, kształt słów). */
  function langScore(text) {
    const s = String(text || "").replace(/[’ʼ`]/g, "'");
    let score = -4 * (s.match(/[ąćęłńóśźż]/gi) || []).length;
    for (const raw of s.split(/[^A-Za-zÀ-ž']+/)) {
      if (!raw) continue;
      if (raw === "I") {
        score += 2;
        continue;
      }
      const w = raw.toLowerCase();
      const fw = (PL_W.has(w) ? -2 : 0) + (EN_W.has(w) ? 2 : 0);
      if (fw) {
        score += fw;
        continue;
      }
      if (w.length < 3 || /[ąćęłńóśźż]/.test(w)) continue;
      for (const [rx, v] of SHAPE) if (rx.test(w)) score += v;
    }
    return score;
  }
  /** "pl", "en" albo null (nie wiadomo). */
  function guessLang(text) {
    const v = langScore(text);
    return v >= 1 ? "en" : v <= -1 ? "pl" : null;
  }
  /** Wspólny język listy (odpowiedzi do wyboru, kolumna par, wyrazy z ramki); def – gdy nie wiadomo. */
  function listLang(items, def) {
    let sum = 0, en = 0, pl = 0;
    for (const it of items || []) {
      const v = langScore(it);
      sum += Math.max(-4, Math.min(4, v));
      if (v >= 1) en++;
      else if (v <= -1) pl++;
    }
    if (pl > en && sum < 0) return "pl";
    if (en > pl && sum > 0) return "en";
    return sum >= 1.5 ? "en" : sum <= -1.5 ? "pl" : def;
  }
  /**
   * Język listy w zadaniu: z treści listy, a gdy się nie da – z polecenia („po polsku”, „co znaczy” / „po angielsku”).
   * other – język drugiej kolumny w dopasowaniu („Połącz angielskie słowa z polskimi”), def – domyślny.
   */
  function colLang(items, question, def, other) {
    const l = listLang(items, null);
    if (l) return l;
    const h = String(question || "");
    const en = /po angielsku|angielsk/i.test(h), pl = /po polsku|polsk|co znaczy|przetłumacz/i.test(h);
    if (other && en && pl) return other === "en" ? "pl" : "en";
    if (pl && !en) return "pl";
    if (en && !pl) return "en";
    return def;
  }
  /**
   * Fragmenty do czytania: [{ text, lang }]. def – język, gdy nie da się rozpoznać; quoted – język cytatów
   * („apple”) i zdań bez rozpoznanych słów w sprawdzianie z angielskiego. Luka czytana jako „luka” / „blank”.
   */
  function speechParts(text, def, quoted) {
    def = def === "en" ? "en" : "pl";
    quoted = quoted === "en" ? "en" : def;
    const out = [];
    const push = (t, lang) => {
      t = String(t).replace(/_{3,}|…{2,}/g, lang === "en" ? " … blank … " : " … luka … ").replace(/\s+/g, " ").trim();
      if (!t || /^[\s.,:;!?…–-]*$/.test(t)) {
        if (t && out.length) out[out.length - 1].text += t;
        return;
      }
      const last = out[out.length - 1];
      if (last && last.lang === lang) last.text += " " + t;
      else out.push({ text: t, lang });
    };
    for (const part of String(text || "").split(/(„[^”]*”|“[^”]*”|"[^"]*")/)) {
      if (!part) continue;
      if (/^[„“"]/.test(part)) {
        const inner = part.slice(1, -1);
        push(inner, guessLang(inner) || quoted);
        continue;
      }
      for (const piece of part.split(/(?<=[.!?…:;])\s+/)) push(piece, guessLang(piece) || (piece.replace(/[^A-Za-zÀ-ž]/g, "").length < 3 ? out.length ? out[out.length - 1].lang : def : def));
    }
    return out;
  }

  /**
   * Pytanie quizu do przeczytania: [{ text, lang }] (polecenie w języku poleceń, treść w języku sprawdzianu).
   * it.sp – języki czytania wyliczone z treści: { c – treść, p – pytanie, o – odpowiedzi do wyboru }.
   */
  function spoken(it) {
    const sp = it.sp || {};
    const cl = sp.c || (it.lang === "en" ? "en" : "pl"), il = it.ilang === "en" ? "en" : "pl";
    const ol = sp.o || listLang(it.options, cl);
    const parts = [];
    if (it.sub) parts.push(...speechParts(dot(it.sub), il, cl));
    parts.push(...speechParts(dot(it.prompt), sp.p || (it.plang === "en" ? "en" : it.plang === "pl" ? "pl" : il), cl));
    if (it.kind === "choice") (it.options || []).forEach((o, k) => parts.push(...speechParts(`${LETTERS[k]}: ${dot(o)}`, ol, cl)));
    const merged = [];
    for (const p of parts) {
      const last = merged[merged.length - 1];
      if (last && last.lang === p.lang) last.text += " " + p.text;
      else merged.push({ ...p });
    }
    return merged;
  }
  const plural = (n, a, b, c) => (n === 1 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c);

  let audio = null;
  function beep(ok, muted) {
    if (muted) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      (ok ? [660, 880] : [220, 150]).forEach((f, k) => {
        const osc = audio.createOscillator(), g = audio.createGain();
        osc.type = ok ? "triangle" : "sawtooth";
        osc.frequency.value = f;
        const t = audio.currentTime + k * 0.12;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(ok ? 0.2 : 0.08, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        osc.connect(g).connect(audio.destination);
        osc.start(t);
        osc.stop(t + 0.22);
      });
    } catch (e) {}
  }

  /**
   * Uruchamia grę w elemencie root.
   * o: { title, items (bez odpowiedzi), check(i, ans, ms) → Promise<wynik>, name, askName, requireName,
   *      onStart(name), onFinish(summary) → Promise<{rank, of}>, allowReplay, onReplay(), onClose(),
   *      speak(text), hush(), readAloud, onReadAloud(on) – czytanie pytań na głos (opcjonalne) }
   */
  function mount(root, o) {
    const items = o.items || [];
    const n = items.length;
    let i = 0, locked = false, timer = 0, advance = 0, t0 = 0, total = 0, streak = 0, correct = 0, best = 0, startedAt = 0;
    let name = o.name || "";
    let muted = false;
    let keys = null;
    let readAloud = Boolean(o.speak && o.readAloud);
    const hush = () => o.hush && o.hush();
    const readNow = () => readAloud && o.speak && items[i] && root.querySelector(".qz-prompt") && o.speak(spoken(items[i]));
    root.classList.add("qz");

    const top = () =>
      h("div", { class: "qz-top" },
        h("div", { class: "qz-title" }, o.title || "Quiz"),
        o.speak
          ? h("button", { class: "qz-icon" + (readAloud ? " on" : ""), title: "Czytaj pytania na głos", "aria-pressed": String(readAloud), onclick: (e) => {
              readAloud = !readAloud;
              e.currentTarget.classList.toggle("on", readAloud);
              e.currentTarget.setAttribute("aria-pressed", String(readAloud));
              if (o.onReadAloud) o.onReadAloud(readAloud);
              if (readAloud && !locked) readNow();
              else hush();
            } }, icon("read"))
          : null,
        h("button", { class: "qz-icon", title: "Dźwięk", onclick: (e) => { muted = !muted; e.currentTarget.replaceChildren(icon(muted ? "mute" : "volume")); } }, icon(muted ? "mute" : "volume")),
        o.onClose ? h("button", { class: "qz-icon", title: "Zakończ quiz", onclick: () => o.onClose() }, icon("x")) : null);

    function screen(...kids) {
      clearTimeout(timer);
      clearTimeout(advance);
      root.replaceChildren(top(), h("div", { class: "qz-stage" }, ...kids));
      root.scrollTop = 0;
    }

    function intro() {
      keys = null;
      const err = h("div", { class: "qz-err" });
      const input = o.askName ? h("input", { class: "qz-name", placeholder: "Twoje imię", value: name, maxlength: "40", oninput: (e) => (name = e.target.value), onkeydown: (e) => e.key === "Enter" && go() }) : null;
      async function go() {
        if (o.requireName && !name.trim()) return void (err.textContent = "Wpisz swoje imię.");
        try {
          if (o.onStart) await o.onStart(name.trim());
        } catch (e) {
          return void (err.textContent = "Nie udało się połączyć z programem. Spróbuj jeszcze raz.");
        }
        countdown(3);
      }
      screen(h("div", { class: "qz-card qz-intro" },
        h("div", { class: "qz-badge" }, icon("game"), "Quiz"),
        h("h1", {}, o.title || "Quiz"),
        h("p", { class: "qz-muted" }, `${n} ${plural(n, "pytanie", "pytania", "pytań")} · na każde masz kilkanaście sekund`),
        h("ul", { class: "qz-rules" },
          h("li", {}, icon("bolt"), h("span", {}, "Im szybciej odpowiesz, tym więcej punktów.")),
          h("li", {}, icon("flame"), h("span", {}, "Seria dobrych odpowiedzi mnoży punkty: 3 z rzędu ×1,5, a 5 z rzędu ×2.")),
          h("li", {}, icon("clock"), h("span", {}, "Gdy skończy się czas, pytanie przepada."))),
        input, err,
        h("button", { class: "qz-btn qz-go", onclick: go }, "Start!")));
      if (input) setTimeout(() => input.focus(), 50);
    }

    function countdown(k) {
      if (k === 0) {
        startedAt = Date.now();
        return question();
      }
      screen(h("div", { class: "qz-count3" }, String(k)));
      timer = setTimeout(() => countdown(k - 1), 650);
    }

    function hud() {
      const mult = streak >= 5 ? 2 : streak >= 3 ? 1.5 : 1;
      return h("div", { class: "qz-hud" },
        h("span", { class: "qz-count" }, `Pytanie ${i + 1} / ${n}`),
        streak ? h("span", { class: "qz-streak" + (streak >= 3 ? " hot" : "") }, icon("flame"), `${streak}${mult > 1 ? ` · ×${String(mult).replace(".", ",")}` : ""}`) : h("span", { class: "qz-streak empty" }),
        h("span", { class: "qz-score" }, `${fmt(total)} pkt`));
    }

    function question() {
      const it = items[i];
      locked = false;
      const fill = h("div", { class: "qz-timefill" });
      const bar = h("div", { class: "qz-timebar" }, fill);
      const q = h("div", { class: "qz-q" }, it.sub ? h("div", { class: "qz-sub" }, it.sub) : null, h("div", { class: "qz-prompt" }, it.prompt), it.figure ? h("img", { class: "qz-fig", src: it.figure, alt: "" }) : null);
      let answers;
      if (it.kind === "type") {
        const inp = h("input", { class: "qz-answer", placeholder: "Wpisz odpowiedź…", autocomplete: "off", autocapitalize: "off", spellcheck: "false", onkeydown: (e) => e.key === "Enter" && answer(inp.value) });
        answers = h("div", { class: "qz-type" }, inp, h("button", { class: "qz-btn", onclick: () => answer(inp.value) }, "Sprawdź"));
        setTimeout(() => inp.focus(), 50);
        keys = null;
      } else {
        const en = it.lang === "en";
        const opts = it.kind === "tf" ? (en ? ["True", "False"] : ["Prawda", "Fałsz"]) : it.options;
        answers = h("div", { class: "qz-tiles" + (it.kind === "tf" ? " tf" : "") },
          opts.map((txt, k) => {
            const val = it.kind === "tf" ? k === 0 : k;
            return h("button", { class: `qz-tile c${it.kind === "tf" ? (k === 0 ? 2 : 3) : k % 4}`, "data-k": String(k), onclick: () => answer(val, k) },
              h("span", { class: "qz-l" }, it.kind === "tf" ? (k === 0 ? (en ? "T" : "P") : "F") : LETTERS[k]), h("span", { class: "qz-t" }, txt));
          }));
        keys = (e) => {
          const key = e.key.toLowerCase();
          if (it.kind === "tf" && (key === "p" || key === "t" || key === "f")) answer(key !== "f", key !== "f" ? 0 : 1);
          const k = "1234".indexOf(key) >= 0 ? "1234".indexOf(key) : "abcd".indexOf(key);
          if (it.kind !== "tf" && k >= 0 && k < opts.length) answer(k, k);
        };
      }
      screen(hud(), bar, q, answers, h("div", { class: "qz-slot" }));
      readNow();
      const limit = (it.limit || 20) * 1000;
      t0 = performance.now();
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          fill.style.transition = `width ${limit}ms linear`;
          fill.style.width = "0%";
        }));
      setTimeout(() => !locked && fill.classList.add("low"), limit * 0.7);
      timer = setTimeout(() => answer(null), limit);
    }

    async function answer(val, tileIndex) {
      if (locked) return;
      locked = true;
      keys = null;
      clearTimeout(timer);
      hush();
      const ms = Math.round(performance.now() - t0);
      const fill = root.querySelector(".qz-timefill");
      if (fill) {
        fill.style.width = getComputedStyle(fill).width;
        fill.style.transition = "none";
      }
      const tiles = root.querySelector(".qz-tiles");
      if (tiles && tileIndex != null) tiles.querySelector(`[data-k="${tileIndex}"]`).classList.add("chosen");
      root.querySelectorAll(".qz-tile, .qz-type button, .qz-type input").forEach((b) => (b.disabled = true));
      const slot = root.querySelector(".qz-slot");
      let r;
      for (;;) {
        try {
          r = await o.check(i, val, ms);
          if (r) break;
          throw new Error("brak wyniku");
        } catch (e) {
          slot.replaceChildren(h("div", { class: "qz-fb bad" }, "Brak połączenia z programem", h("div", {}, "Sprawdź Wi-Fi.")));
          await new Promise((res) => slot.append(h("button", { class: "qz-btn ghost", onclick: res }, "Spróbuj ponownie")));
          slot.replaceChildren();
        }
      }
      total = r.total;
      streak = r.streak;
      best = Math.max(best, streak);
      if (r.correct) correct++;
      const it = items[i];
      if (tiles) {
        tiles.classList.add("done");
        const rightK = it.kind === "tf" ? (r.answer ? 0 : 1) : r.answer;
        const rt = tiles.querySelector(`[data-k="${rightK}"]`);
        if (rt) rt.classList.add("right");
        if (tileIndex != null && !r.correct) tiles.querySelector(`[data-k="${tileIndex}"]`).classList.add("wrong");
      } else {
        const inp = root.querySelector(".qz-answer");
        if (inp) inp.classList.add(r.correct ? "right" : "wrong");
      }
      root.querySelector(".qz-hud").replaceWith(hud());
      beep(r.correct, muted);
      const last = i >= n - 1;
      const next = () => {
        clearTimeout(advance);
        i++;
        if (i < n) question();
        else finish();
      };
      slot.replaceChildren(
        h("div", { class: "qz-fb " + (r.correct ? "ok" : "bad") },
          r.correct ? `Dobrze! +${fmt(r.points)}` : r.timeout ? "Czas minął" : "Niestety…",
          !r.correct ? h("div", {}, "Poprawnie: ", h("b", {}, r.answerText)) : streak >= 3 ? h("div", {}, `Seria ${streak} – punkty ×${String(r.multiplier).replace(".", ",")}`) : null),
        h("button", { class: "qz-btn ghost qz-next", onclick: next }, last ? "Wynik →" : "Dalej →"));
      keys = (e) => (e.key === "Enter" || e.key === " ") && next();
      advance = setTimeout(next, r.correct ? 2200 : 3400);
    }

    async function finish() {
      keys = null;
      const summary = { points: total, correct, total: n, best, seconds: Math.round((Date.now() - startedAt) / 1000), name: name.trim() };
      screen(h("div", { class: "qz-card" }, h("div", { class: "qz-muted" }, "Liczę punkty…")));
      let extra = null;
      try {
        if (o.onFinish) extra = await o.onFinish(summary);
      } catch (e) {}
      const pct = n ? correct / n : 0;
      const stars = pct >= 0.9 ? 3 : pct >= 0.6 ? 2 : pct >= 0.3 ? 1 : 0;
      const min = Math.floor(summary.seconds / 60), sec = summary.seconds % 60;
      screen(h("div", { class: "qz-card qz-end" },
        h("div", { class: "qz-badge" }, icon("trophy"), pct >= 0.9 ? "Mistrzostwo" : pct >= 0.6 ? "Świetny wynik" : "Dobra robota"),
        h("div", { class: "qz-stars" }, [0, 1, 2].map((k) => icon("star", k < stars ? "on" : "off"))),
        h("div", { class: "qz-big" }, `${fmt(total)} pkt`),
        extra && extra.rank ? h("p", { class: "qz-rank" }, extra.provisional ? `Na razie ${extra.rank}. miejsce z ${extra.of} – inni jeszcze grają` : `Miejsce: ${extra.rank} z ${extra.of}`) : null,
        h("div", { class: "qz-stats" },
          h("div", {}, h("b", {}, `${correct} / ${n}`), h("span", {}, "poprawne")),
          h("div", {}, h("b", {}, icon("flame"), String(best)), h("span", {}, "najdłuższa seria")),
          h("div", {}, h("b", {}, `${min}:${String(sec).padStart(2, "0")}`), h("span", {}, "czas"))),
        h("div", { class: "qz-actions" },
          o.allowReplay && o.onReplay ? h("button", { class: "qz-btn", onclick: () => o.onReplay() }, "Zagraj jeszcze raz") : null,
          o.onClose ? h("button", { class: "qz-btn ghost", onclick: () => o.onClose(true) }, "Zakończ") : null)));
    }

    const onKey = (e) => {
      if (keys && !(e.target && e.target.tagName === "INPUT")) keys(e);
    };
    document.addEventListener("keydown", onKey);
    intro();

    return {
      destroy() {
        hush();
        clearTimeout(timer);
        clearTimeout(advance);
        document.removeEventListener("keydown", onKey);
        root.replaceChildren();
        root.classList.remove("qz");
      },
    };
  }

  return { norm, isCorrect, points, multiplier, tally, mount, spoken, speechParts, guessLang, langScore, listLang, colLang };
});
