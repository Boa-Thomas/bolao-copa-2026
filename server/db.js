"use strict";

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const Database = require("better-sqlite3");

const ROOT = path.resolve(__dirname, "..");
const DB_PATH = process.env.BOLAO_DB || path.join(ROOT, "data", "bolao.db");
const SEED_PATH = process.env.BOLAO_SEED || path.join(ROOT, "data", "matches.seed.json");

const PTS_EXACT = Number(process.env.PTS_EXACT || 10);
const PTS_OUTCOME = Number(process.env.PTS_OUTCOME || 5);

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    name_lower TEXT NOT NULL UNIQUE,
    token      TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS matches (
    id          TEXT PRIMARY KEY,
    grp         TEXT NOT NULL,
    kickoff_utc TEXT NOT NULL,
    venue       TEXT,
    home_name   TEXT NOT NULL,
    home_code   TEXT NOT NULL,
    away_name   TEXT NOT NULL,
    away_code   TEXT NOT NULL,
    home_score  INTEGER,
    away_score  INTEGER,
    finished    INTEGER NOT NULL DEFAULT 0,
    sort_order  INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS predictions (
    user_id    INTEGER NOT NULL,
    match_id   TEXT NOT NULL,
    home       INTEGER NOT NULL,
    away       INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, match_id),
    FOREIGN KEY (user_id)  REFERENCES users(id)   ON DELETE CASCADE,
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
  );
`);

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

// Minimal fallback so the app runs even before the research seed file exists.
const FALLBACK_SEED = [
  { id: "m01", group: "Grupo A", kickoff_utc: "2026-06-19T19:00:00Z", venue: "Estádio Azteca, Cidade do México", home: { name: "México", code: "mx" }, away: { name: "Croácia", code: "hr" } },
  { id: "m02", group: "Grupo B", kickoff_utc: "2026-06-19T22:00:00Z", venue: "BC Place, Vancouver", home: { name: "Canadá", code: "ca" }, away: { name: "Bélgica", code: "be" } },
  { id: "m03", group: "Grupo G", kickoff_utc: "2026-06-20T19:00:00Z", venue: "MetLife Stadium, Nova Jersey", home: { name: "Brasil", code: "br" }, away: { name: "Sérvia", code: "rs" } },
  { id: "m04", group: "Grupo D", kickoff_utc: "2026-06-20T22:00:00Z", venue: "AT&T Stadium, Dallas", home: { name: "Argentina", code: "ar" }, away: { name: "Nigéria", code: "ng" } },
  { id: "m05", group: "Grupo H", kickoff_utc: "2026-06-21T19:00:00Z", venue: "Hard Rock Stadium, Miami", home: { name: "França", code: "fr" }, away: { name: "Dinamarca", code: "dk" } },
  { id: "m06", group: "Grupo F", kickoff_utc: "2026-06-21T22:00:00Z", venue: "Lumen Field, Seattle", home: { name: "Inglaterra", code: "gb-eng" }, away: { name: "Equador", code: "ec" } },
];

function loadSeedData() {
  try {
    if (fs.existsSync(SEED_PATH)) {
      const raw = fs.readFileSync(SEED_PATH, "utf8");
      const data = JSON.parse(raw);
      if (Array.isArray(data) && data.length) return data;
      console.warn("[seed] arquivo vazio ou inválido, usando fallback:", SEED_PATH);
    } else {
      console.warn("[seed] arquivo não encontrado, usando fallback:", SEED_PATH);
    }
  } catch (err) {
    console.error("[seed] falha ao ler seed, usando fallback:", err.message);
  }
  return FALLBACK_SEED;
}

const upsertMatch = db.prepare(`
  INSERT INTO matches (id, grp, kickoff_utc, venue, home_name, home_code, away_name, away_code, sort_order)
  VALUES (@id, @grp, @kickoff_utc, @venue, @home_name, @home_code, @away_name, @away_code, @sort_order)
  ON CONFLICT(id) DO UPDATE SET
    grp=excluded.grp,
    kickoff_utc=excluded.kickoff_utc,
    venue=excluded.venue,
    home_name=excluded.home_name,
    home_code=excluded.home_code,
    away_name=excluded.away_name,
    away_code=excluded.away_code,
    sort_order=excluded.sort_order
`);

/** Upserts matches from the seed. Preserves any results already entered. */
function seedMatches() {
  const data = loadSeedData();
  const rows = data
    .map((m, i) => ({
      id: String(m.id),
      grp: m.group || m.grp || "Grupo",
      kickoff_utc: m.kickoff_utc,
      venue: m.venue || null,
      home_name: m.home?.name ?? "A definir",
      home_code: m.home?.code ?? "un",
      away_name: m.away?.name ?? "A definir",
      away_code: m.away?.code ?? "un",
      _t: Date.parse(m.kickoff_utc) || 0,
      _i: i,
    }))
    .sort((a, b) => a._t - b._t || a._i - b._i)
    .map((m, idx) => ({ ...m, sort_order: idx }));

  const tx = db.transaction((items) => {
    for (const r of items) upsertMatch.run(r);
  });
  tx(rows);
  return rows.length;
}

// ---------------------------------------------------------------------------
// Statements
// ---------------------------------------------------------------------------

const stmt = {
  userByLower: db.prepare("SELECT * FROM users WHERE name_lower = ?"),
  userByToken: db.prepare("SELECT * FROM users WHERE token = ?"),
  insertUser: db.prepare(
    "INSERT INTO users (name, name_lower, token, created_at) VALUES (@name, @name_lower, @token, @created_at)"
  ),
  allMatches: db.prepare("SELECT * FROM matches ORDER BY sort_order"),
  matchById: db.prepare("SELECT * FROM matches WHERE id = ?"),
  predsByUser: db.prepare("SELECT match_id, home, away FROM predictions WHERE user_id = ?"),
  upsertPred: db.prepare(`
    INSERT INTO predictions (user_id, match_id, home, away, updated_at)
    VALUES (@user_id, @match_id, @home, @away, @updated_at)
    ON CONFLICT(user_id, match_id) DO UPDATE SET
      home=excluded.home, away=excluded.away, updated_at=excluded.updated_at
  `),
  deletePred: db.prepare("DELETE FROM predictions WHERE user_id = ? AND match_id = ?"),
  setResult: db.prepare(
    "UPDATE matches SET home_score=@home, away_score=@away, finished=1 WHERE id=@id"
  ),
  clearResult: db.prepare(
    "UPDATE matches SET home_score=NULL, away_score=NULL, finished=0 WHERE id=?"
  ),
  ranking: db.prepare(`
    SELECT
      u.id   AS id,
      u.name AS name,
      COUNT(p.match_id) AS palpites,
      COALESCE(SUM(CASE WHEN m.finished=1 THEN 1 ELSE 0 END), 0) AS avaliados,
      COALESCE(SUM(
        CASE WHEN m.finished=1 AND p.home=m.home_score AND p.away=m.away_score
             THEN 1 ELSE 0 END), 0) AS exatos,
      COALESCE(SUM(
        CASE WHEN m.finished=1 THEN
          CASE
            WHEN p.home=m.home_score AND p.away=m.away_score THEN @exact
            WHEN (p.home > p.away AND m.home_score > m.away_score)
              OR (p.home < p.away AND m.home_score < m.away_score)
              OR (p.home = p.away AND m.home_score = m.away_score) THEN @outcome
            ELSE 0
          END
        ELSE 0 END), 0) AS points
    FROM users u
    LEFT JOIN predictions p ON p.user_id = u.id
    LEFT JOIN matches m     ON m.id = p.match_id
    GROUP BY u.id
    ORDER BY points DESC, exatos DESC, palpites DESC, u.name COLLATE NOCASE ASC
  `),
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function normalizeName(raw) {
  return String(raw || "").trim().replace(/\s+/g, " ").slice(0, 32);
}

function loginOrCreate(rawName) {
  const name = normalizeName(rawName);
  if (!name) return null;
  const existing = stmt.userByLower.get(name.toLowerCase());
  if (existing) return existing;
  const user = {
    name,
    name_lower: name.toLowerCase(),
    token: crypto.randomBytes(24).toString("hex"),
    created_at: new Date().toISOString(),
  };
  const info = stmt.insertUser.run(user);
  return { id: info.lastInsertRowid, ...user };
}

const getUserByToken = (token) => (token ? stmt.userByToken.get(token) : undefined);
const getMatches = () => stmt.allMatches.all();
const getMatch = (id) => stmt.matchById.get(id);

function getPredictions(userId) {
  const out = {};
  for (const row of stmt.predsByUser.all(userId)) {
    out[row.match_id] = { home: row.home, away: row.away };
  }
  return out;
}

function savePrediction(userId, matchId, home, away) {
  stmt.upsertPred.run({
    user_id: userId,
    match_id: matchId,
    home,
    away,
    updated_at: new Date().toISOString(),
  });
}

const removePrediction = (userId, matchId) => stmt.deletePred.run(userId, matchId);
const setResult = (id, home, away) => stmt.setResult.run({ id, home, away });
const clearResult = (id) => stmt.clearResult.run(id);
const getRanking = () => stmt.ranking.all({ exact: PTS_EXACT, outcome: PTS_OUTCOME });

module.exports = {
  db,
  seedMatches,
  loginOrCreate,
  getUserByToken,
  getMatches,
  getMatch,
  getPredictions,
  savePrediction,
  removePrediction,
  setResult,
  clearResult,
  getRanking,
  PTS_EXACT,
  PTS_OUTCOME,
  DB_PATH,
  SEED_PATH,
};
