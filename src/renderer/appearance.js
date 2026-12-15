"use strict";
// Okno „Wygląd”: motyw (zestaw kolorów) i tryb jasny / ciemny. To samo ustawia menu Widok → Motyw.
// Zapis robi proces główny (config.json); motyw zmienia się od razu, bez przeładowania (palette.js).

const LOOKS = [
  { id: "zeszyt", name: "Zeszyt", desc: "kartka w kratkę, czerwony margines, granatowy atrament" },
  { id: "kolorowy", name: "Kolorowy", desc: "każda sekcja i każda odpowiedź A–D w innym kolorze" },
  { id: "granat", name: "Granatowy", desc: "ciemnogranatowy pasek boczny, żółte wyróżnienia" },
  { id: "kontrast", name: "Wysoki kontrast", desc: "czarny tekst, grube ramki, większa czcionka" },
  { id: "klasyczny", name: "Klasyczny", desc: "jasnoszary, jak w pierwszych wersjach" },
];
const look = { palette: "zeszyt", theme: "system" };

function lookPreview(id) {
  return `<span class="pv" data-pv="${id}" aria-hidden="true">
    <span class="pv-side"><i class="pv-logo"></i><i class="pv-nav on"></i><i class="pv-nav"></i><i class="pv-nav"></i><i class="pv-nav"></i></span>
    <span class="pv-main"><span class="pv-sheet"><i></i><i class="short"></i><i class="sel"></i><i></i><i class="short"></i></span><span class="pv-btn"></span></span>
  </span>`;
}

function renderLook() {
  $("#look-palettes").innerHTML = LOOKS.map((l) => {
    const on = l.id === look.palette;
    return `<button class="look-card${on ? " active" : ""}" data-look="${l.id}" role="radio" aria-checked="${on}">
      ${lookPreview(l.id)}
      <span class="look-name">${l.name}${l.id === "zeszyt" ? ' <span class="muted small">domyślny</span>' : ""}<svg class="ico"><use href="#i-check"/></svg></span>
      <span class="look-desc">${l.desc}</span>
    </button>`;
  }).join("");
  document.querySelectorAll("#look-mode button").forEach((b) => b.classList.toggle("active", b.dataset.mode === look.theme));
}

async function openLook() {
  Object.assign(look, await window.api.lookGet());
  renderLook();
  openDialog("modal-look");
}

$("#look-palettes").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-look]");
  if (!b || b.dataset.look === look.palette) return;
  Object.assign(look, await window.api.lookSet({ palette: b.dataset.look }));
  renderLook();
});
$("#look-mode").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-mode]");
  if (!b || b.dataset.mode === look.theme) return;
  Object.assign(look, await window.api.lookSet({ theme: b.dataset.mode }));
  renderLook();
});
$("#btn-look").addEventListener("click", openLook);
$("#btn-look-close").addEventListener("click", () => closeDialog("modal-look"));

// zmiana z menu Widok, gdy okno jest otwarte
window.api.onPalette((p) => {
  look.palette = p;
  if (!$("#modal-look").classList.contains("hidden")) renderLook();
});

// menu Widok → Wygląd…
const prevMenuExtraLook = onMenuExtra;
onMenuExtra = function (action, arg) {
  if (action === "look") return openLook();
  return prevMenuExtraLook(action, arg);
};
