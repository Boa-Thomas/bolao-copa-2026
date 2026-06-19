/* Tema claro/escuro. Aplica cedo (no <head>) para evitar flash.
   Preferência: escolha manual (localStorage) > preferência do sistema. */
(function () {
  "use strict";
  const KEY = "bolao:theme";
  const mql = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  const systemTheme = () => (mql && mql.matches ? "dark" : "light");
  const current = () => localStorage.getItem(KEY) || systemTheme();
  const apply = (t) => { document.documentElement.dataset.theme = t; };

  apply(current()); // antes do paint

  const MOON = '<svg viewBox="0 0 24 24" fill="none"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" fill="currentColor"/></svg>';
  const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.2" fill="currentColor" stroke="none"/><path d="M12 2v2.2M12 19.8V22M4.4 4.4l1.6 1.6M18 18l1.6 1.6M2 12h2.2M19.8 12H22M4.4 19.6l1.6-1.6M18 6l1.6-1.6"/></svg>';

  function refresh() {
    const dark = current() === "dark";
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.innerHTML = dark ? SUN : MOON;
      btn.setAttribute("aria-label", dark ? "Mudar para tema claro" : "Mudar para tema escuro");
      btn.setAttribute("title", dark ? "Tema claro" : "Tema escuro");
    });
  }

  function toggle() {
    const t = current() === "dark" ? "light" : "dark";
    localStorage.setItem(KEY, t);
    apply(t);
    refresh();
  }

  // Acompanha o sistema enquanto o usuário não escolheu manualmente.
  if (mql && mql.addEventListener) {
    mql.addEventListener("change", () => { if (!localStorage.getItem(KEY)) { apply(systemTheme()); refresh(); } });
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => btn.addEventListener("click", toggle));
    refresh();
  });

  window.__theme = { toggle, get: current };
})();
