// Durable storage: one SQLite file (node:sqlite, built into Node 22.13+). WAL mode, so a crash
// loses at most the statement in flight; every state change is a transaction.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'unclassified',
  title TEXT,
  source TEXT NOT NULL,
  source_ref TEXT,
  sample INTEGER NOT NULL DEFAULT 0,
  client_name TEXT,
  client_email TEXT,
  contact_verification TEXT NOT NULL DEFAULT 'unverified',
  request_text TEXT NOT NULL,
  fingerprint TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  quote_gbp REAL,
  agreed_fee_gbp REAL,
  deadline_requested TEXT,
  deadline_proposed TEXT,
  approval TEXT,
  client_agreed TEXT,
  blocker TEXT,
  blocked_from TEXT,
  paused INTEGER NOT NULL DEFAULT 0,
  workspace TEXT,
  delivery_dir TEXT
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS jobs_email ON jobs(client_email);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  at TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  channel TEXT NOT NULL,
  author TEXT,
  subject TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL,            -- in: received|duplicate ; out: draft|approved|sent|rejected
  purpose TEXT,                    -- out: reply|clarification|handover|routing
  external_id TEXT,
  approved_by TEXT,
  approved_at TEXT
);
CREATE INDEX IF NOT EXISTS messages_job ON messages(job_id);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  job_id TEXT,
  type TEXT NOT NULL,
  actor TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS events_job ON events(job_id);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  job_id TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'queued',  -- queued|running|done|dead|cancelled
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL,
  run_at TEXT NOT NULL,
  lease_owner TEXT,
  lease_until TEXT,
  idempotency_key TEXT UNIQUE,
  checkpoint TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_ready ON tasks(status, run_at);

CREATE TABLE IF NOT EXISTS seen_events (
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  at TEXT NOT NULL,
  job_id TEXT,
  PRIMARY KEY (source, external_id)
);

CREATE TABLE IF NOT EXISTS costs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  job_id TEXT,
  budget TEXT NOT NULL,            -- client|portfolio|system
  kind TEXT NOT NULL,
  amount_gbp REAL NOT NULL,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  job_id TEXT,
  text TEXT NOT NULL,
  dedupe_key TEXT UNIQUE,
  delivered TEXT
);

CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL REFERENCES jobs(id),
  at TEXT NOT NULL,
  text TEXT NOT NULL,
  classification TEXT,             -- in_scope|additional_scope|question|unclear
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'open'
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS heartbeats (
  worker TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  pid INTEGER,
  info TEXT
);

CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
`;

export const now = () => new Date().toISOString();

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  db.tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  return db;
}

export function logEvent(db, { jobId = null, type, actor = 'agent', detail = {} }) {
  db.prepare('INSERT INTO events (at, job_id, type, actor, detail) VALUES (?,?,?,?,?)')
    .run(now(), jobId, type, actor, JSON.stringify(detail));
}

export function getSetting(db, key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}

export function setSetting(db, key, value, by) {
  db.prepare(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at, updated_by=excluded.updated_by`)
    .run(key, JSON.stringify(value), now(), by);
  logEvent(db, { type: 'setting.changed', actor: by, detail: { key, value } });
}

export function nextId(db, name, prefix) {
  db.prepare('INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1').run(name);
  const { value } = db.prepare('SELECT value FROM counters WHERE name = ?').get(name);
  return `${prefix}-${String(value).padStart(4, '0')}`;
}
