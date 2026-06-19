"use strict";

// CLI: força o (re)carregamento das partidas a partir do seed JSON.
// Uso: node server/seed.js   (ou: npm run seed)
const db = require("./db");

const n = db.seedMatches();
console.log(`[seed] ${n} partidas carregadas a partir de ${db.SEED_PATH}`);
process.exit(0);
