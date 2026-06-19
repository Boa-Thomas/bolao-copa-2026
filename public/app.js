/* ============================================================
   Bolão Copa 2026 — client logic (talks to the backend API)
   Auth: name-only login -> opaque token kept in localStorage.
   ============================================================ */

(function () {
  "use strict";

  const LS_AUTH = "bolao:auth"; // { id, name, token }

  let auth = null;
  /** @type {Array} */ let matches = [];
  /** @type {Record<string,{home:number,away:number}>} */ let predictions = {};
  let serverOffset = 0; // (relógio do servidor) - (relógio do cliente), em ms
  let lockTimer = null;

  const $ = (sel) => document.querySelector(sel);
  const el = {
    loginView: $("#loginView"),
    appView: $("#appView"),
    loginForm: $("#loginForm"),
    loginSubmit: $("#loginSubmit"),
    nameInput: $("#nameInput"),
    loginError: $("#loginError"),
    userName: $("#userName"),
    userAvatar: $("#userAvatar"),
    logoutBtn: $("#logoutBtn"),
    matchesList: $("#matchesList"),
    rankingList: $("#rankingList"),
    rankingHint: $("#rankingHint"),
    progressDone: $("#progressDone"),
    progressTotal: $("#progressTotal"),
    progressFill: $("#progressFill"),
    toast: $("#toast"),
  };

  // ---------- API ----------
  async function api(method, path, body, useAuth) {
    const headers = { "Content-Type": "application/json" };
    if (useAuth && auth) headers["Authorization"] = "Bearer " + auth.token;
    const res = await fetch(path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch (_) { /* no body */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || "Erro " + res.status);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ---------- Formatting ----------
  const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  function localDate(iso) { return new Date(iso); } // kickoff_utc -> local Date
  function dayKey(iso) {
    const d = localDate(iso);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  }
  function formatDayHeading(iso) {
    const d = localDate(iso);
    return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
  }
  function formatTime(iso) {
    const d = localDate(iso);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  function flagUrl(code) { return `https://flagcdn.com/w80/${code}.png`; }
  function initials(name) {
    const parts = String(name).trim().split(/\s+/);
    return ((parts[0]?.[0] || "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }
  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function outcomePoints(pred, result) {
    if (!result || !pred) return null;
    if (pred.home === result.home && pred.away === result.away) return "exact";
    const ps = Math.sign(pred.home - pred.away);
    const rs = Math.sign(result.home - result.away);
    return ps === rs ? "outcome" : "miss";
  }

  // ---------- Auth ----------
  function loadAuth() {
    try { return JSON.parse(localStorage.getItem(LS_AUTH) || "null"); }
    catch (_) { return null; }
  }
  function saveAuth(a) { localStorage.setItem(LS_AUTH, JSON.stringify(a)); }

  async function enterApp() {
    el.userName.textContent = auth.name;
    el.userAvatar.textContent = initials(auth.name);
    el.loginView.hidden = true;
    el.appView.hidden = false;
    await loadData();
  }

  function logout() {
    auth = null;
    localStorage.removeItem(LS_AUTH);
    clearTimeout(lockTimer);
    predictions = {};
    matches = [];
    el.appView.hidden = true;
    el.loginView.hidden = false;
    el.nameInput.value = "";
    el.nameInput.focus();
  }

  el.loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = el.nameInput.value.trim().replace(/\s+/g, " ");
    if (!name) { showLoginError("Digite seu nome para entrar."); return; }
    el.loginError.hidden = true;
    el.loginSubmit.disabled = true;
    el.loginSubmit.textContent = "Entrando…";
    try {
      const user = await api("POST", "/api/login", { name });
      auth = user;
      saveAuth(auth);
      await enterApp();
    } catch (err) {
      showLoginError(err.message || "Não foi possível entrar.");
    } finally {
      el.loginSubmit.disabled = false;
      el.loginSubmit.textContent = "Entrar no bolão";
    }
  });
  el.nameInput.addEventListener("input", () => {
    if (!el.loginError.hidden && el.nameInput.value.trim()) el.loginError.hidden = true;
  });
  el.logoutBtn.addEventListener("click", logout);

  function showLoginError(msg) {
    el.loginError.textContent = msg;
    el.loginError.hidden = false;
    el.nameInput.focus();
  }

  // ---------- Data ----------
  async function loadData() {
    el.matchesList.setAttribute("aria-busy", "true");
    try {
      const [mData, pData] = await Promise.all([
        api("GET", "/api/matches"),
        api("GET", "/api/predictions", null, true),
      ]);
      matches = mData.matches || [];
      if (mData.now) serverOffset = Date.parse(mData.now) - Date.now();
      predictions = pData.predictions || {};
      renderMatches();
      updateProgress();
      armLockTimer();
    } catch (err) {
      if (err.status === 401) { logout(); return; }
      el.matchesList.innerHTML = `<div class="empty">Falha ao carregar: ${escapeHtml(err.message)}</div>`;
    } finally {
      el.matchesList.setAttribute("aria-busy", "false");
    }
  }

  // ---------- Render matches ----------
  function renderMatches() {
    if (!matches.length) {
      el.matchesList.innerHTML = `<div class="empty">Nenhum jogo cadastrado ainda.</div>`;
      return;
    }
    // Foco em "próximos jogos": mostra jogos abertos (palpitáveis) e jogos já
    // encerrados (com resultado). Esconde os que começaram mas ainda não têm
    // resultado lançado, para não poluir a lista.
    const visible = matches.filter((m) => !m.locked || m.finished);
    if (!visible.length) {
      el.matchesList.innerHTML = `<div class="empty">Nenhum jogo aberto no momento. Volte quando o próximo começar a se aproximar. 🏆</div>`;
      return;
    }
    const order = [];
    const byDay = new Map();
    for (const m of visible) {
      const k = dayKey(m.kickoff_utc);
      if (!byDay.has(k)) { byDay.set(k, []); order.push(k); }
      byDay.get(k).push(m);
    }

    const frag = document.createDocumentFragment();
    for (const k of order) {
      const dayMatches = byDay.get(k);
      const section = document.createElement("section");
      section.className = "daygroup";
      const h = document.createElement("h2");
      h.className = "daygroup__date";
      h.textContent = formatDayHeading(dayMatches[0].kickoff_utc);
      section.appendChild(h);
      for (const m of dayMatches) section.appendChild(buildMatchCard(m));
      frag.appendChild(section);
    }
    el.matchesList.innerHTML = "";
    el.matchesList.appendChild(frag);
    el.progressTotal.textContent = String(openMatchesCount());
  }

  function buildMatchCard(match) {
    const pred = predictions[match.id] || null;
    const card = document.createElement("article");
    card.className = "match" + (match.locked ? " is-locked" : "");
    card.dataset.matchId = match.id;

    const metaRight = match.finished
      ? `<span class="match__badge match__badge--done">Encerrado</span>`
      : match.locked
      ? `<span class="match__badge match__badge--live">Em jogo</span>`
      : `<span class="match__time">${formatTime(match.kickoff_utc)}${match.venue ? " · " + escapeHtml(match.venue) : ""}</span>`;

    // center column: editable inputs, or read-only result
    let center;
    if (match.finished && match.result) {
      const oc = outcomePoints(pred, match.result);
      const pillClass = oc === "exact" ? "result__pill--exact" : oc === "outcome" ? "result__pill--ok" : oc === "miss" ? "result__pill--miss" : "";
      const yourLine = pred
        ? `<span class="result__you ${pillClass}">seu palpite: ${pred.home}×${pred.away}${oc === "exact" ? " · cravou!" : oc === "outcome" ? " · acertou" : ""}</span>`
        : `<span class="result__you result__you--none">você não palpitou</span>`;
      center = `
        <div class="result">
          <div class="result__score">${match.result.home} <span class="score__sep">×</span> ${match.result.away}</div>
          ${yourLine}
        </div>`;
    } else if (match.locked) {
      const h = pred ? pred.home : "–";
      const a = pred ? pred.away : "–";
      center = `
        <div class="score score--locked" title="Jogo já começou">
          <span class="score__box">${h}</span>
          <span class="score__sep">×</span>
          <span class="score__box">${a}</span>
        </div>`;
    } else {
      center = `
        <div class="score">
          <input class="score__input" data-side="home" type="number" inputmode="numeric"
            min="0" max="99" placeholder="-" aria-label="Placar ${escapeHtml(match.home.name)}" />
          <span class="score__sep">×</span>
          <input class="score__input" data-side="away" type="number" inputmode="numeric"
            min="0" max="99" placeholder="-" aria-label="Placar ${escapeHtml(match.away.name)}" />
        </div>`;
    }

    card.innerHTML = `
      <div class="match__meta">
        <span class="match__group">${escapeHtml(match.group)}</span>
        ${metaRight}
      </div>
      <div class="match__row">
        <div class="team team--home">
          <span class="team__name team__order">${escapeHtml(match.home.name)}</span>
          <img class="team__flag" src="${flagUrl(match.home.code)}" alt="" loading="lazy" width="40" height="28" onerror="this.style.visibility='hidden'" />
        </div>
        ${center}
        <div class="team team--away">
          <img class="team__flag" src="${flagUrl(match.away.code)}" alt="" loading="lazy" width="40" height="28" onerror="this.style.visibility='hidden'" />
          <span class="team__name team__order">${escapeHtml(match.away.name)}</span>
        </div>
      </div>
      <div class="match__foot">
        <span class="match__saved" data-saved>
          <svg viewBox="0 0 24 24" fill="none"><path d="M5 13l4 4L19 7" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          Palpite salvo
        </span>
      </div>
    `;

    if (!match.finished && !match.locked) wireInputs(match, card, pred);
    else card.querySelector(".match__foot").remove();

    return card;
  }

  function wireInputs(match, card, pred) {
    const homeInput = card.querySelector('input[data-side="home"]');
    const awayInput = card.querySelector('input[data-side="away"]');
    if (pred) {
      homeInput.value = String(pred.home);
      awayInput.value = String(pred.away);
      reflectFilled(homeInput); reflectFilled(awayInput);
      showSaved(card, true);
    }
    const onEdit = () => scheduleSave(match.id, card, homeInput, awayInput);
    homeInput.addEventListener("input", () => { sanitize(homeInput); reflectFilled(homeInput); onEdit(); });
    awayInput.addEventListener("input", () => { sanitize(awayInput); reflectFilled(awayInput); onEdit(); });
  }

  function sanitize(input) {
    let v = input.value.replace(/[^\d]/g, "");
    if (v.length > 2) v = v.slice(0, 2);
    if (v !== "" && Number(v) > 99) v = "99";
    input.value = v;
  }
  function reflectFilled(input) { input.classList.toggle("is-filled", input.value !== ""); }
  function showSaved(card, show) {
    const b = card.querySelector("[data-saved]");
    if (b) b.classList.toggle("show", !!show);
  }

  // Debounced save per match.
  const timers = new Map();
  function scheduleSave(matchId, card, homeInput, awayInput) {
    showSaved(card, false);
    clearTimeout(timers.get(matchId));
    const t = setTimeout(() => savePrediction(matchId, card, homeInput, awayInput), 500);
    timers.set(matchId, t);
  }

  async function savePrediction(matchId, card, homeInput, awayInput) {
    const homeStr = homeInput.value;
    const awayStr = awayInput.value;

    // Both empty -> delete prediction.
    if (homeStr === "" && awayStr === "") {
      if (predictions[matchId]) {
        try { await api("DELETE", `/api/predictions/${matchId}`, null, true); } catch (_) {}
        delete predictions[matchId];
        updateProgress();
      }
      return;
    }
    // Incomplete -> wait for both.
    if (homeStr === "" || awayStr === "") return;

    const home = Number(homeStr);
    const away = Number(awayStr);
    try {
      await api("PUT", `/api/predictions/${matchId}`, { home, away }, true);
      predictions[matchId] = { home, away };
      showSaved(card, true);
      flashToast("Palpite salvo");
      updateProgress();
    } catch (err) {
      if (err.status === 409) {
        flashToast("Esse jogo já começou");
        await loadData();
      } else if (err.status === 401) {
        logout();
      } else {
        flashToast(err.message || "Falha ao salvar");
      }
    }
  }

  // ---------- Progress ----------
  function openMatchesCount() { return matches.filter((m) => !m.locked).length; }
  function openPredictionsCount() {
    return matches.filter((m) => !m.locked && predictions[m.id]).length;
  }
  function updateProgress() {
    const total = openMatchesCount();
    const done = openPredictionsCount();
    el.progressDone.textContent = String(done);
    el.progressTotal.textContent = String(total);
    el.progressFill.style.width = (total ? (done / total) * 100 : 0) + "%";
  }

  // ---------- Lock timer (trava no kickoff, alinhado ao servidor) ----------
  function effectiveNow() { return Date.now() + serverOffset; }

  function armLockTimer() {
    clearTimeout(lockTimer);
    const now = effectiveNow();
    let next = Infinity;
    for (const m of matches) {
      if (m.finished) continue;
      const t = Date.parse(m.kickoff_utc);
      if (Number.isFinite(t) && t > now) next = Math.min(next, t);
    }
    if (!Number.isFinite(next)) return;
    const delay = next - now + 400; // pequena folga após o kickoff
    if (delay > 2147483647) return; // além do limite do setTimeout (~24,8 dias)
    lockTimer = setTimeout(() => {
      // Recarrega: o servidor passa a marcar o jogo como locked e ele sai da
      // lista de palpitáveis. Re-arma para o próximo kickoff.
      if (!el.appView.hidden) loadData();
    }, Math.max(400, delay));
  }

  // ---------- Ranking ----------
  async function loadRanking() {
    el.rankingList.innerHTML = `<div class="empty">Carregando ranking…</div>`;
    try {
      const data = await api("GET", "/api/ranking");
      const rows = data.ranking || [];
      const s = data.scoring || { exact: 10, outcome: 5 };
      el.rankingHint.textContent = `Placar exato = ${s.exact} pts · acertou o vencedor = ${s.outcome} pts.`;
      if (!rows.length) {
        el.rankingList.innerHTML = `<div class="empty">Ninguém entrou no bolão ainda.</div>`;
        return;
      }
      el.rankingList.innerHTML = rows.map((r, i) => {
        const you = auth && r.id === auth.id;
        return `
          <div class="participant${you ? " is-you" : ""}">
            <span class="participant__rank">${medal(i)}</span>
            <span class="avatar">${initials(r.name)}</span>
            <span class="participant__info">
              <span class="participant__name">${escapeHtml(r.name)}${you ? '<span class="you">você</span>' : ""}</span>
              <span class="participant__sub">${r.exatos} cravada${r.exatos === 1 ? "" : "s"} · ${r.palpites} palpite${r.palpites === 1 ? "" : "s"}</span>
            </span>
            <span class="participant__points"><strong>${r.points}</strong> pts</span>
          </div>`;
      }).join("");
    } catch (err) {
      el.rankingList.innerHTML = `<div class="empty">Falha ao carregar ranking: ${escapeHtml(err.message)}</div>`;
    }
  }
  function medal(i) { return i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : String(i + 1); }

  // ---------- Tabs ----------
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => t.classList.remove("is-active"));
      tab.classList.add("is-active");
      const which = tab.dataset.tab;
      $("#tab-matches").hidden = which !== "matches";
      $("#tab-ranking").hidden = which !== "ranking";
      if (which === "ranking") loadRanking();
      if (which === "matches") loadData();
    });
  });

  // ---------- Toast ----------
  let toastTimer = null;
  function flashToast(msg) {
    el.toast.innerHTML = `<svg viewBox="0 0 24 24" fill="none"><path d="M5 13l4 4L19 7" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>${escapeHtml(msg)}`;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), 1600);
  }

  // ---------- Boot ----------
  (async function boot() {
    auth = loadAuth();
    if (auth && auth.token) {
      try {
        await api("GET", "/api/me", null, true); // validate token
        await enterApp();
        return;
      } catch (_) {
        localStorage.removeItem(LS_AUTH);
        auth = null;
      }
    }
    el.nameInput.focus();
  })();
})();
