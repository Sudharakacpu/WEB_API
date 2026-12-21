import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";

const dataDir = path.resolve(process.cwd(), "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "solar.db"));
db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");

export function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS provinces (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS districts (
      id INTEGER PRIMARY KEY,
      province_id INTEGER NOT NULL REFERENCES provinces(id),
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS substations (
      id INTEGER PRIMARY KEY,
      district_id INTEGER NOT NULL REFERENCES districts(id),
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      capacity_kw REAL NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS installations (
      id INTEGER PRIMARY KEY,
      substation_id INTEGER NOT NULL REFERENCES substations(id),
      name TEXT NOT NULL,
      meter_id TEXT NOT NULL UNIQUE,
      device_key TEXT NOT NULL,
      capacity_kw REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS readings (
      id INTEGER PRIMARY KEY,
      installation_id INTEGER NOT NULL REFERENCES installations(id),
      timestamp TEXT NOT NULL,
      power_kw REAL NOT NULL,
      energy_kwh REAL NOT NULL,
      voltage_v REAL NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(installation_id, timestamp)
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL,
      province_id INTEGER REFERENCES provinces(id),
      district_id INTEGER REFERENCES districts(id),
      api_key TEXT NOT NULL UNIQUE
    );
  `);
}

export default db;
