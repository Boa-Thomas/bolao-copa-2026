/* ============================================================
   Bolão Copa 2026 — admin (organizador) — lança resultados
   ============================================================ */
(function () {
  "use strict";

  const SS_TOKEN = "bolao:adminToken";
  let token = sessionStorage.getItem(SS_TOKEN) || "";

  const $ = (s) => document.querySelector(s);
  const gateView = $("#gateView");
  const adminView = $("#adminView");
  const gateForm = $("#gateForm");
  const tokenInput = $("#tokenInput");
  const gateError = $("#gateError");
  const gateSubmit = $("#gateSubmit");
  const gateLogout = $("#gateLogout");
  const adminList = $("#adminList");
  const toast = $("#toast");

  const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fmt(iso) {
    const d = new Date(iso);
    return `${WEEKDAYS[d.getDay()]} ${d.getDate()}/${MONTHS[d.getMonth()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  function flagUrl(code) { return `https://flagcdn.com/w80/${code}.png`; }

  async function api(method, path, body, admin) {
    const headers = { "Content-Type": "application/json" };
    if (admin) headers["X-Admin-Token"] = token;
    const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = await res.json(); } catch (_) {}
    if (!res.ok) {
      const err = new Error((data && data.error) || "Erro " + res.status);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  let toastTimer = null;
  function flashToast(msg) {
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 1600);
  }

  // ---------- Gate ----------
  gateForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    token = tokenInput.value.trim();
    if (!token) return;
    gateSubmit.disabled = true;
    gateSubmit.textContent = "Verificando…";
    try {
      await api("POST", "/api/admin/check", {}, true);
      sessionStorage.setItem(SS_TOKEN, token);
      enterAdmin();
    } catch (err) {
      gateError.textContent = err.status === 403 ? "Token inválido." : err.message;
      gateError.hidden = false;
    } finally {
      gateSubmit.disabled = false;
      gateSubmit.textContent = "Entrar";
    }
  });
  gateLogout.addEventListener("click", () => {
    sessionStorage.removeItem(SS_TOKEN);
    token = "";
    adminView.hidden = true;
    gateView.hidden = false;
    tokenInput.value = "";
  });

  async function enterAdmin() {
    gateView.hidden = true;
    adminView.hidden = false;
    await loadMatches();
  }

  // ---------- List ----------
  async function loadMatches() {
    adminList.innerHTML = `<div class="empty">Carregando…</div>`;
    try {
      const data = await api("GET", "/api/matches");
      const matches = data.matches || [];
      if (!matches.length) {
        adminList.innerHTML = `<div class="empty">Nenhum jogo cadastrado.</div>`;
        return;
      }
      adminList.innerHTML = "";
      for (const m of matches) adminList.appendChild(buildRow(m));
    } catch (err) {
      adminList.innerHTML = `<div class="empty">Falha: ${escapeHtml(err.message)}</div>`;
    }
  }

  function buildRow(m) {
    const card = document.createElement("article");
    card.className = "match" + (m.finished ? " is-finished" : "");
    const r = m.result || {};
    card.innerHTML = `
      <div class="match__meta">
        <span class="match__group">${escapeHtml(m.group)}</span>
        <span class="match__time">${fmt(m.kickoff_utc)}${m.finished ? " · encerrado" : ""}</span>
      </div>
      <div class="match__row">
        <div class="team team--home">
          <span class="team__name team__order">${escapeHtml(m.home.name)}</span>
          <img class="team__flag" src="${flagUrl(m.home.code)}" alt="" width="40" height="28" onerror="this.style.visibility='hidden'" />
        </div>
        <div class="score">
          <input class="score__input" data-side="home" type="number" inputmode="numeric" min="0" max="99" placeholder="-" value="${r.home ?? ""}" />
          <span class="score__sep">×</span>
          <input class="score__input" data-side="away" type="number" inputmode="numeric" min="0" max="99" placeholder="-" value="${r.away ?? ""}" />
        </div>
        <div class="team team--away">
          <img class="team__flag" src="${flagUrl(m.away.code)}" alt="" width="40" height="28" onerror="this.style.visibility='hidden'" />
          <span class="team__name team__order">${escapeHtml(m.away.name)}</span>
        </div>
      </div>
      <div class="match__foot match__foot--admin">
        <button class="btn btn--ghost btn--sm" data-act="clear" type="button"${m.finished ? "" : " hidden"}>Limpar</button>
        <button class="btn btn--primary btn--sm" data-act="save" type="button">Salvar resultado</button>
      </div>
    `;

    const home = card.querySelector('input[data-side="home"]');
    const away = card.querySelector('input[data-side="away"]');
    [home, away].forEach((inp) => inp.addEventListener("input", () => {
      let v = inp.value.replace(/[^\d]/g, "").slice(0, 2);
      if (v !== "" && Number(v) > 99) v = "99";
      inp.value = v;
    }));

    card.querySelector('[data-act="save"]').addEventListener("click", async () => {
      if (home.value === "" || away.value === "") { flashToast("Preencha os dois placares"); return; }
      try {
        await api("POST", "/api/admin/result", { matchId: m.id, home: Number(home.value), away: Number(away.value) }, true);
        flashToast("Resultado salvo");
        loadMatches();
      } catch (err) { flashToast(err.message || "Falha ao salvar"); }
    });

    card.querySelector('[data-act="clear"]').addEventListener("click", async () => {
      try {
        await api("DELETE", `/api/admin/result/${m.id}`, null, true);
        flashToast("Jogo reaberto");
        loadMatches();
      } catch (err) { flashToast(err.message || "Falha"); }
    });

    return card;
  }

  // ---------- Boot ----------
  if (token) {
    api("POST", "/api/admin/check", {}, true).then(enterAdmin).catch(() => {
      sessionStorage.removeItem(SS_TOKEN);
      token = "";
      tokenInput.focus();
    });
  } else {
    tokenInput.focus();
  }
})();
