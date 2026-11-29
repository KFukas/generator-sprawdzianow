"use strict";
// Zestaw kolorów (Widok → Kolory, themes.css). Wczytywany w <head>, zanim okno się narysuje –
// program od razu startuje w wybranych kolorach. Zmiana w menu działa bez ponownego uruchamiania.
(() => {
  const set = (p) => {
    if (p && p !== "klasyczny") document.documentElement.dataset.palette = p;
    else delete document.documentElement.dataset.palette;
  };
  set(new URLSearchParams(location.search).get("palette"));
  if (window.api && window.api.onPalette) window.api.onPalette(set);
})();
