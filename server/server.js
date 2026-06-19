"use strict";

const path = require("path");
const crypto = require("crypto");
const express = require("express");
const db = require("./db");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");

let ADMIN_TOKEN = process.env.ADMIN_TOKEN && process.env.ADMIN_TOKEN.trim();
if (!ADMIN_TOKEN) {
  ADMIN_TOKEN = crypto.randomBytes(16).toString("hex");
  console.log("\n[admin] ADMIN_TOKEN não definido. Token gerado para esta execução:");
  console.log("        " + ADMIN_TOKEN + "\n");
}

// Seed matches on boot (idempotent; preserves results).
const seeded = db.seedMatches();
console.log(`[seed] ${seeded} partidas carregadas.`);

const app = express();
app.use(express.json({ limit: "32kb" }));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function authUser(req, res, next) {
  const header = req.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : req.get("x-token") || "";
  const user = db.getUserByToken(token);
  if (!user) return res.status(401).json({ error: "Não autenticado." });
  req.user = user;
  next();
}

function authAdmin(req, res, next) {
  const token = req.get("x-admin-token") || "";
  // Constant-time compare to avoid token leakage via timing.
  const a = Buffer.from(token);
  const b = Buffer.from(ADMIN_TOKEN);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) return res.status(403).json({ error: "Token de admin inválido." });
  next();
}

function isLocked(match) {
  const t = Date.parse(match.kickoff_utc);
  // Fail-closed: sem horário válido, trava o palpite (mais seguro do que liberar
  // para sempre). O servidor é a fonte da verdade — a trava vale no momento da
  // escrita, comparando o relógio do servidor com o kickoff em UTC.
  if (!Number.isFinite(t)) return true;
  return Date.now() >= t;
}

function publicMatch(m) {
  return {
    id: m.id,
    group: m.grp,
    kickoff_utc: m.kickoff_utc,
    venue: m.venue,
    home: { name: m.home_name, code: m.home_code },
    away: { name: m.away_name, code: m.away_code },
    finished: !!m.finished,
    locked: isLocked(m) || !!m.finished,
    result: m.finished ? { home: m.home_score, away: m.away_score } : null,
  };
}

function parseScore(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 99) return undefined; // undefined = invalid
  return n;
}

// ---------------------------------------------------------------------------
// Routes — auth
// ---------------------------------------------------------------------------

app.post("/api/login", (req, res) => {
  const user = db.loginOrCreate(req.body && req.body.name);
  if (!user) return res.status(400).json({ error: "Informe um nome válido." });
  res.json({ id: user.id, name: user.name, token: user.token });
});

app.get("/api/me", authUser, (req, res) => {
  res.json({ id: req.user.id, name: req.user.name });
});

// ---------------------------------------------------------------------------
// Routes — matches & predictions
// ---------------------------------------------------------------------------

app.get("/api/matches", (req, res) => {
  res.json({ matches: db.getMatches().map(publicMatch), now: new Date().toISOString() });
});

app.get("/api/predictions", authUser, (req, res) => {
  res.json({ predictions: db.getPredictions(req.user.id) });
});

app.put("/api/predictions/:matchId", authUser, (req, res) => {
  const match = db.getMatch(req.params.matchId);
  if (!match) return res.status(404).json({ error: "Jogo não encontrado." });
  if (isLocked(match)) return res.status(409).json({ error: "Jogo já começou — palpite encerrado." });

  const home = parseScore(req.body && req.body.home);
  const away = parseScore(req.body && req.body.away);
  if (home === undefined || away === undefined) {
    return res.status(400).json({ error: "Placar inválido (use números de 0 a 99)." });
  }
  if (home === null || away === null) {
    return res.status(400).json({ error: "Preencha os dois placares." });
  }

  db.savePrediction(req.user.id, match.id, home, away);
  res.json({ ok: true, prediction: { home, away } });
});

app.delete("/api/predictions/:matchId", authUser, (req, res) => {
  const match = db.getMatch(req.params.matchId);
  if (!match) return res.status(404).json({ error: "Jogo não encontrado." });
  if (isLocked(match)) return res.status(409).json({ error: "Jogo já começou — palpite encerrado." });
  db.removePrediction(req.user.id, req.params.matchId);
  res.json({ ok: true });
});

app.get("/api/ranking", (req, res) => {
  res.json({ ranking: db.getRanking(), scoring: { exact: db.PTS_EXACT, outcome: db.PTS_OUTCOME } });
});

// ---------------------------------------------------------------------------
// Routes — admin
// ---------------------------------------------------------------------------

app.post("/api/admin/check", authAdmin, (req, res) => res.json({ ok: true }));

app.post("/api/admin/result", authAdmin, (req, res) => {
  const { matchId, home, away } = req.body || {};
  const match = db.getMatch(matchId);
  if (!match) return res.status(404).json({ error: "Jogo não encontrado." });

  const h = parseScore(home);
  const a = parseScore(away);
  if (h === undefined || a === undefined || h === null || a === null) {
    return res.status(400).json({ error: "Placar inválido." });
  }
  db.setResult(matchId, h, a);
  res.json({ ok: true });
});

app.delete("/api/admin/result/:matchId", authAdmin, (req, res) => {
  const match = db.getMatch(req.params.matchId);
  if (!match) return res.status(404).json({ error: "Jogo não encontrado." });
  db.clearResult(req.params.matchId);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Static + boot
// ---------------------------------------------------------------------------

app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));

app.use((err, req, res, next) => {
  console.error("[error]", err);
  res.status(500).json({ error: "Erro interno." });
});

app.listen(PORT, HOST, () => {
  console.log(`[bolão] rodando em http://${HOST}:${PORT}`);
  console.log(`[bolão] banco: ${db.DB_PATH}`);
});
