import express from "express";
import cors from "cors";
import swaggerUi from "swagger-ui-express";
import db, { initializeDatabase } from "./db.js";
import { sendError } from "./errors.js";
import openapi from "./openapi.js";

initializeDatabase();

const app = express();
app.disable("x-powered-by");
app.use(cors());
app.use(express.json({ limit: "1mb" }));

function now() {
  return new Date().toISOString();
}

function etagFor(row) {
  return `W/"${Buffer.from(JSON.stringify(row)).toString("base64url").slice(0, 32)}"`;
}

function readAuth(req, res, next) {
  const key = req.header("X-API-Key");
  if (!key) return sendError(res, 401, "UNAUTHENTICATED", "An API key is required");
  const user = db.prepare("SELECT * FROM users WHERE api_key = ?").get(key);
  if (!user) return sendError(res, 401, "INVALID_API_KEY", "The supplied API key is invalid");
  req.user = user;
  next();
}

function enforceJurisdiction(req, res, installationId) {
  const user = req.user;
  if (user.role === "national") return null;
  if (user.role === "province") {
    const row = db.prepare(`
      SELECT p.id FROM installations i
      JOIN substations s ON s.id = i.substation_id
      JOIN districts d ON d.id = s.district_id
      JOIN provinces p ON p.id = d.province_id
      WHERE i.id = ?
    `).get(installationId);
    if (!row || row.id !== user.province_id) return sendError(res, 403, "FORBIDDEN_JURISDICTION", "Outside your province");
  }
  if (user.role === "district") {
    const row = db.prepare(`
      SELECT d.id FROM installations i
      JOIN substations s ON s.id = i.substation_id
      JOIN districts d ON d.id = s.district_id
      WHERE i.id = ?
    `).get(installationId);
    if (!row || row.id !== user.district_id) return sendError(res, 403, "FORBIDDEN_JURISDICTION", "Outside your district");
  }
  return null;
}

function conditionalGet(req, res, row) {
  if (!row) return null;
  const etag = etagFor(row);
  res.set("ETag", etag);
  res.set("Cache-Control", "private, max-age=0, must-revalidate");
  if (req.headers["if-none-match"] === etag) {
    res.status(304).end();
    return true;
  }
  return false;
}

app.get("/api/v1", (_req, res) => {
  res.json({
    name: "SLSEA Real-Time Solar Generation API",
    version: "1.0",
    links: {
      provinces: "/api/v1/provinces",
      documentation: "/docs",
      openapi: "/openapi.json"
    }
  });
});

app.use("/docs", swaggerUi.serve, swaggerUi.setup(openapi));
app.get("/openapi.json", (_req, res) => res.json(openapi));

app.get("/api/v1/provinces", readAuth, (req, res) => {
  let provinces = db.prepare("SELECT id, name, code, updated_at FROM provinces ORDER BY id").all();
  if (req.user.role === "province") provinces = provinces.filter((p) => p.id === req.user.province_id);
  if (req.user.role === "district") {
    const district = db.prepare("SELECT province_id FROM districts WHERE id = ?").get(req.user.district_id);
    provinces = district ? provinces.filter((p) => p.id === district.province_id) : [];
  }
  res.json({ data: provinces, count: provinces.length });
});

app.get("/api/v1/provinces/:provinceId", readAuth, (req, res) => {
  const id = Number(req.params.provinceId);
  const province = db.prepare("SELECT id, name, code, updated_at FROM provinces WHERE id = ?").get(id);
  if (!province) return sendError(res, 404, "NOT_FOUND", "Province not found", { resource: "province", id });
  if (conditionalGet(req, res, province)) return;
  res.json(province);
});

app.post("/api/v1/provinces", (req, res) => {
  const { name, code } = req.body;
  if (!name || !code) return sendError(res, 400, "VALIDATION_ERROR", "name and code are required");
  try {
    const result = db.prepare("INSERT INTO provinces (name, code, updated_at) VALUES (?, ?, ?)").run(name, code, now());
    res.status(201).location(`/api/v1/provinces/${result.lastInsertRowid}`).json(db.prepare("SELECT * FROM provinces WHERE id = ?").get(result.lastInsertRowid));
  } catch (error) {
    sendError(res, 409, "CONFLICT", "Province already exists", { detail: error.message });
  }
});

app.put("/api/v1/provinces/:provinceId", (req, res) => {
  const id = Number(req.params.provinceId);
  if (!req.body.name || !req.body.code) return sendError(res, 400, "VALIDATION_ERROR", "name and code are required");
  const result = db.prepare("UPDATE provinces SET name = ?, code = ?, updated_at = ? WHERE id = ?").run(req.body.name, req.body.code, now(), id);
  if (!result.changes) return sendError(res, 404, "NOT_FOUND", "Province not found", { resource: "province", id });
  res.json(db.prepare("SELECT * FROM provinces WHERE id = ?").get(id));
});

app.delete("/api/v1/provinces/:provinceId", (req, res) => {
  const id = Number(req.params.provinceId);
  const result = db.prepare("DELETE FROM provinces WHERE id = ?").run(id);
  if (!result.changes) return sendError(res, 404, "NOT_FOUND", "Province not found", { resource: "province", id });
  res.status(204).end();
});

app.get("/api/v1/provinces/:provinceId/districts", readAuth, (req, res) => {
  const provinceId = Number(req.params.provinceId);
  if (req.user.role === "province" && provinceId !== req.user.province_id) return sendError(res, 403, "FORBIDDEN_JURISDICTION", "Outside your province");
  if (req.user.role === "district") {
    const district = db.prepare("SELECT * FROM districts WHERE id = ?").get(req.user.district_id);
    if (!district || district.province_id !== provinceId) return sendError(res, 403, "FORBIDDEN_JURISDICTION", "Outside your jurisdiction");
  }
  const districts = db.prepare("SELECT id, province_id, name, code, updated_at FROM districts WHERE province_id = ? ORDER BY id").all(provinceId);
  res.json({ data: districts, count: districts.length });
});

app.post("/api/v1/districts", (req, res) => {
  const { province_id, name, code } = req.body;
  if (!province_id || !name || !code) return sendError(res, 400, "VALIDATION_ERROR", "province_id, name and code are required");
  if (!db.prepare("SELECT id FROM provinces WHERE id = ?").get(province_id)) return sendError(res, 404, "NOT_FOUND", "Province not found");
  try {
    const result = db.prepare("INSERT INTO districts (province_id, name, code, updated_at) VALUES (?, ?, ?, ?)").run(province_id, name, code, now());
    res.status(201).location(`/api/v1/districts/${result.lastInsertRowid}`).json(db.prepare("SELECT * FROM districts WHERE id = ?").get(result.lastInsertRowid));
  } catch (error) {
    sendError(res, 409, "CONFLICT", "District already exists", { detail: error.message });
  }
});

app.get("/api/v1/districts/:districtId", readAuth, (req, res) => {
  const id = Number(req.params.districtId);
  if (req.user.role === "district" && id !== req.user.district_id) return sendError(res, 403, "FORBIDDEN_JURISDICTION", "Outside your district");
  const district = db.prepare("SELECT id, province_id, name, code, updated_at FROM districts WHERE id = ?").get(id);
  if (!district) return sendError(res, 404, "NOT_FOUND", "District not found", { resource: "district", id });
  if (conditionalGet(req, res, district)) return;
  res.json(district);
});

app.put("/api/v1/districts/:districtId", (req, res) => {
  const id = Number(req.params.districtId);
  const { province_id, name, code } = req.body;
  if (!province_id || !name || !code) return sendError(res, 400, "VALIDATION_ERROR", "province_id, name and code are required");
  const result = db.prepare("UPDATE districts SET province_id = ?, name = ?, code = ?, updated_at = ? WHERE id = ?").run(province_id, name, code, now(), id);
  if (!result.changes) return sendError(res, 404, "NOT_FOUND", "District not found", { resource: "district", id });
  res.json(db.prepare("SELECT * FROM districts WHERE id = ?").get(id));
});

app.delete("/api/v1/districts/:districtId", (req, res) => {
  const id = Number(req.params.districtId);
  const result = db.prepare("DELETE FROM districts WHERE id = ?").run(id);
  if (!result.changes) return sendError(res, 404, "NOT_FOUND", "District not found", { resource: "district", id });
  res.status(204).end();
});

app.get("/api/v1/districts/:districtId/substations", readAuth, (req, res) => {
  const districtId = Number(req.params.districtId);
  if (req.user.role === "district" && districtId !== req.user.district_id) return sendError(res, 403, "FORBIDDEN_JURISDICTION", "Outside your district");
  const substations = db.prepare("SELECT id, district_id, name, code, capacity_kw, updated_at FROM substations WHERE district_id = ? ORDER BY id").all(districtId);
  res.json({ data: substations, count: substations.length });
});

app.post("/api/v1/substations", (req, res) => {
  const { district_id, name, code, capacity_kw } = req.body;
  if (!district_id || !name || !code || capacity_kw === undefined) return sendError(res, 400, "VALIDATION_ERROR", "district_id, name, code and capacity_kw are required");
  if (!db.prepare("SELECT id FROM districts WHERE id = ?").get(district_id)) return sendError(res, 404, "NOT_FOUND", "District not found");
  try {
    const result = db.prepare("INSERT INTO substations (district_id, name, code, capacity_kw, updated_at) VALUES (?, ?, ?, ?, ?)").run(district_id, name, code, capacity_kw, now());
    res.status(201).location(`/api/v1/substations/${result.lastInsertRowid}`).json(db.prepare("SELECT * FROM substations WHERE id = ?").get(result.lastInsertRowid));
  } catch (error) {
    sendError(res, 409, "CONFLICT", "Substation already exists", { detail: error.message });
  }
});

app.get("/api/v1/substations/:substationId", readAuth, (req, res) => {
  const id = Number(req.params.substationId);
  const substation = db.prepare("SELECT * FROM substations WHERE id = ?").get(id);
  if (!substation) return sendError(res, 404, "NOT_FOUND", "Substation not found", { resource: "substation", id });
  if (req.user.role === "district") {
    if (substation.district_id !== req.user.district_id) return sendError(res, 403, "FORBIDDEN_JURISDICTION", "Outside your district");
  }
  if (conditionalGet(req, res, substation)) return;
  res.json(substation);
});

app.put("/api/v1/substations/:substationId", (req, res) => {
  const id = Number(req.params.substationId);
  const { district_id, name, code, capacity_kw } = req.body;
  if (!district_id || !name || !code || capacity_kw === undefined) return sendError(res, 400, "VALIDATION_ERROR", "district_id, name, code and capacity_kw are required");
  const result = db.prepare("UPDATE substations SET district_id = ?, name = ?, code = ?, capacity_kw = ?, updated_at = ? WHERE id = ?").run(district_id, name, code, capacity_kw, now(), id);
  if (!result.changes) return sendError(res, 404, "NOT_FOUND", "Substation not found", { resource: "substation", id });
  res.json(db.prepare("SELECT * FROM substations WHERE id = ?").get(id));
});

app.delete("/api/v1/substations/:substationId", (req, res) => {
  const id = Number(req.params.substationId);
  const result = db.prepare("DELETE FROM substations WHERE id = ?").run(id);
  if (!result.changes) return sendError(res, 404, "NOT_FOUND", "Substation not found", { resource: "substation", id });
  res.status(204).end();
});

app.get("/api/v1/substations/:substationId/installations", readAuth, (req, res) => {
  const substationId = Number(req.params.substationId);
  const substation = db.prepare("SELECT district_id FROM substations WHERE id = ?").get(substationId);
  if (!substation) return sendError(res, 404, "NOT_FOUND", "Substation not found");
  if (req.user.role === "district" && substation.district_id !== req.user.district_id) return sendError(res, 403, "FORBIDDEN_JURISDICTION", "Outside your district");
  const installations = db.prepare("SELECT id, substation_id, name, meter_id, capacity_kw, status, updated_at FROM installations WHERE substation_id = ? ORDER BY id").all(substationId);
  res.json({ data: installations, count: installations.length });
});

app.post("/api/v1/installations", (req, res) => {
  const { substation_id, name, meter_id, device_key, capacity_kw, status = "active" } = req.body;
  if (!substation_id || !name || !meter_id || !device_key || capacity_kw === undefined) return sendError(res, 400, "VALIDATION_ERROR", "substation_id, name, meter_id, device_key and capacity_kw are required");
  if (!db.prepare("SELECT id FROM substations WHERE id = ?").get(substation_id)) return sendError(res, 404, "NOT_FOUND", "Substation not found");
  try {
    const result = db.prepare("INSERT INTO installations (substation_id, name, meter_id, device_key, capacity_kw, status, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(substation_id, name, meter_id, device_key, capacity_kw, status, now());
    res.status(201).location(`/api/v1/installations/${result.lastInsertRowid}`).json(db.prepare("SELECT id, substation_id, name, meter_id, capacity_kw, status, updated_at FROM installations WHERE id = ?").get(result.lastInsertRowid));
  } catch (error) {
    sendError(res, 409, "CONFLICT", "Installation already exists", { detail: error.message });
  }
});

app.get("/api/v1/installations/:installationId", readAuth, (req, res) => {
  const id = Number(req.params.installationId);
  const forbidden = enforceJurisdiction(req, res, id);
  if (forbidden) return;
  const installation = db.prepare(`
    SELECT i.id, i.substation_id, i.name, i.meter_id, i.capacity_kw, i.status, i.updated_at,
           s.name AS substation_name, d.id AS district_id, d.name AS district_name,
           p.id AS province_id, p.name AS province_name
    FROM installations i
    JOIN substations s ON s.id = i.substation_id
    JOIN districts d ON d.id = s.district_id
    JOIN provinces p ON p.id = d.province_id
    WHERE i.id = ?
  `).get(id);
  if (!installation) return sendError(res, 404, "NOT_FOUND", "Installation not found", { resource: "installation", id });
  if (conditionalGet(req, res, installation)) return;
  res.json(installation);
});

app.put("/api/v1/installations/:installationId", (req, res) => {
  const id = Number(req.params.installationId);
  const { substation_id, name, meter_id, capacity_kw, status = "active" } = req.body;
  if (!substation_id || !name || !meter_id || capacity_kw === undefined) return sendError(res, 400, "VALIDATION_ERROR", "substation_id, name, meter_id and capacity_kw are required");
  const result = db.prepare("UPDATE installations SET substation_id = ?, name = ?, meter_id = ?, capacity_kw = ?, status = ?, updated_at = ? WHERE id = ?").run(substation_id, name, meter_id, capacity_kw, status, now(), id);
  if (!result.changes) return sendError(res, 404, "NOT_FOUND", "Installation not found", { resource: "installation", id });
  res.json(db.prepare("SELECT id, substation_id, name, meter_id, capacity_kw, status, updated_at FROM installations WHERE id = ?").get(id));
});

app.delete("/api/v1/installations/:installationId", (req, res) => {
  const id = Number(req.params.installationId);
  const result = db.prepare("DELETE FROM installations WHERE id = ?").run(id);
  if (!result.changes) return sendError(res, 404, "NOT_FOUND", "Installation not found", { resource: "installation", id });
  res.status(204).end();
});

app.get("/api/v1/installations/:installationId/composite", readAuth, (req, res) => {
  const id = Number(req.params.installationId);
  const denied = enforceJurisdiction(req, res, id);
  if (denied) return;
  const installation = db.prepare("SELECT id, substation_id, name, meter_id, capacity_kw, status, updated_at FROM installations WHERE id = ?").get(id);
  if (!installation) return sendError(res, 404, "NOT_FOUND", "Installation not found");
  const substation = db.prepare("SELECT * FROM substations WHERE id = ?").get(installation.substation_id);
  const district = db.prepare("SELECT * FROM districts WHERE id = ?").get(substation.district_id);
  const province = db.prepare("SELECT * FROM provinces WHERE id = ?").get(district.province_id);
  const latest = db.prepare("SELECT * FROM readings WHERE installation_id = ? ORDER BY timestamp DESC LIMIT 1").get(id);
  res.json({ installation, substation, district, province, latest_reading: latest });
});

app.get("/api/v1/installations/:installationId/last-reading", readAuth, (req, res) => {
  const id = Number(req.params.installationId);
  const denied = enforceJurisdiction(req, res, id);
  if (denied) return;
  if (!db.prepare("SELECT id FROM installations WHERE id = ?").get(id)) return sendError(res, 404, "NOT_FOUND", "Installation not found");
  const reading = db.prepare("SELECT * FROM readings WHERE installation_id = ? ORDER BY timestamp DESC LIMIT 1").get(id);
  if (!reading) return sendError(res, 404, "READING_NOT_FOUND", "No readings exist for this installation");
  if (conditionalGet(req, res, reading)) return;
  res.json(reading);
});

app.get("/api/v1/installations/:installationId/readings", readAuth, (req, res) => {
  const id = Number(req.params.installationId);
  const denied = enforceJurisdiction(req, res, id);
  if (denied) return;
  if (!db.prepare("SELECT id FROM installations WHERE id = ?").get(id)) return sendError(res, 404, "NOT_FOUND", "Installation not found");

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 100));
  const from = req.query.from;
  const to = req.query.to;
  const sort = req.query.sort === "timestamp_asc" ? "ASC" : "DESC";
  const offset = (page - 1) * limit;
  const conditions = ["installation_id = ?"];
  const params = [id];
  if (from) { conditions.push("timestamp >= ?"); params.push(String(from)); }
  if (to) { conditions.push("timestamp <= ?"); params.push(String(to)); }
  const where = conditions.join(" AND ");
  const total = db.prepare(`SELECT COUNT(*) AS count FROM readings WHERE ${where}`).get(...params).count;
  const readings = db.prepare(`SELECT * FROM readings WHERE ${where} ORDER BY timestamp ${sort} LIMIT ? OFFSET ?`).all(...params, limit, offset);

  res.set("Cache-Control", "private, max-age=0, must-revalidate");
  const base = `${req.protocol}://${req.get("host")}${req.baseUrl}${req.path}`;
  const query = new URLSearchParams();
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  if (req.query.sort) query.set("sort", req.query.sort);
  query.set("limit", String(limit));
  const next = page * limit < total ? `${base}?${new URLSearchParams({ ...Object.fromEntries(query), page: String(page + 1) })}` : null;
  const previous = page > 1 ? `${base}?${new URLSearchParams({ ...Object.fromEntries(query), page: String(page - 1) })}` : null;
  res.json({ data: readings, pagination: { page, limit, total, next, previous } });
});

app.get("/api/v1/districts/:districtId/summary", readAuth, (req, res) => {
  const districtId = Number(req.params.districtId);
  if (req.user.role === "district" && districtId !== req.user.district_id) return sendError(res, 403, "FORBIDDEN_JURISDICTION", "Outside your district");
  const district = db.prepare("SELECT * FROM districts WHERE id = ?").get(districtId);
  if (!district) return sendError(res, 404, "NOT_FOUND", "District not found");
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const power = db.prepare(`
    SELECT COALESCE(SUM(r.power_kw), 0) AS current_total_kw
    FROM readings r JOIN installations i ON i.id = r.installation_id
    JOIN substations s ON s.id = i.substation_id
    WHERE s.district_id = ? AND r.timestamp = (
      SELECT MAX(r2.timestamp) FROM readings r2 WHERE r2.installation_id = r.installation_id
    )
  `).get(districtId).current_total_kw;
  const energy = db.prepare(`
    SELECT COALESCE(SUM(r.energy_kwh), 0) AS today_kwh
    FROM readings r JOIN installations i ON i.id = r.installation_id
    JOIN substations s ON s.id = i.substation_id
    WHERE s.district_id = ? AND r.timestamp >= ?
  `).get(districtId, start.toISOString()).today_kwh;
  res.json({ district_id: districtId, current_total_kw: power, today_total_kwh: energy, generated_at: now() });
});

app.post("/api/v1/installations/:installationId/readings", (req, res) => {
  const id = Number(req.params.installationId);
  const meterKey = req.header("X-Device-Key");
  const installation = db.prepare("SELECT * FROM installations WHERE id = ?").get(id);
  if (!installation) return sendError(res, 404, "NOT_FOUND", "Installation not found", { resource: "installation", id });
  if (!meterKey || meterKey !== installation.device_key) return sendError(res, 401, "DEVICE_UNAUTHORIZED", "The device key does not authorize this installation");
  const { timestamp, power_kw, energy_kwh, voltage_v } = req.body;
  if (!timestamp || power_kw === undefined || energy_kwh === undefined || voltage_v === undefined) {
    return sendError(res, 400, "VALIDATION_ERROR", "timestamp, power_kw, energy_kwh and voltage_v are required");
  }
  if (Number.isNaN(Date.parse(timestamp)) || power_kw < 0 || energy_kwh < 0 || voltage_v < 0) {
    return sendError(res, 400, "VALIDATION_ERROR", "Invalid reading values");
  }
  try {
    const result = db.prepare("INSERT INTO readings (installation_id, timestamp, power_kw, energy_kwh, voltage_v, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, new Date(timestamp).toISOString(), power_kw, energy_kwh, voltage_v, now());
    const location = `/api/v1/installations/${id}/readings/${result.lastInsertRowid}`;
    res.status(201).location(location).json(db.prepare("SELECT * FROM readings WHERE id = ?").get(result.lastInsertRowid));
  } catch (error) {
    sendError(res, 409, "READING_CONFLICT", "A reading already exists for this timestamp", { detail: error.message });
  }
});

app.get("/api/v1/installations/:installationId/readings/:readingId", readAuth, (req, res) => {
  const id = Number(req.params.installationId);
  const denied = enforceJurisdiction(req, res, id);
  if (denied) return;
  const reading = db.prepare("SELECT * FROM readings WHERE id = ? AND installation_id = ?").get(req.params.readingId, id);
  if (!reading) return sendError(res, 404, "NOT_FOUND", "Reading not found");
  if (conditionalGet(req, res, reading)) return;
  res.json(reading);
});

app.put("/api/v1/installations/:installationId/readings/:readingId", (req, res) => {
  const id = Number(req.params.installationId);
  const meterKey = req.header("X-Device-Key");
  const installation = db.prepare("SELECT * FROM installations WHERE id = ?").get(id);
  if (!installation) return sendError(res, 404, "NOT_FOUND", "Installation not found");
  if (!meterKey || meterKey !== installation.device_key) return sendError(res, 401, "DEVICE_UNAUTHORIZED", "The device key does not authorize this installation");
  const { timestamp, power_kw, energy_kwh, voltage_v } = req.body;
  if (!timestamp || power_kw === undefined || energy_kwh === undefined || voltage_v === undefined) return sendError(res, 400, "VALIDATION_ERROR", "timestamp, power_kw, energy_kwh and voltage_v are required");
  const result = db.prepare("UPDATE readings SET timestamp = ?, power_kw = ?, energy_kwh = ?, voltage_v = ?, updated_at = ? WHERE id = ? AND installation_id = ?").run(new Date(timestamp).toISOString(), power_kw, energy_kwh, voltage_v, now(), req.params.readingId, id);
  if (!result.changes) return sendError(res, 404, "NOT_FOUND", "Reading not found");
  res.json(db.prepare("SELECT * FROM readings WHERE id = ?").get(req.params.readingId));
});

app.delete("/api/v1/installations/:installationId/readings/:readingId", (req, res) => {
  const id = Number(req.params.installationId);
  const meterKey = req.header("X-Device-Key");
  const installation = db.prepare("SELECT * FROM installations WHERE id = ?").get(id);
  if (!installation) return sendError(res, 401, "DEVICE_UNAUTHORIZED", "The device key does not authorize this installation");
  if (!meterKey || meterKey !== installation.device_key) return sendError(res, 401, "DEVICE_UNAUTHORIZED", "The device key does not authorize this installation");
  const result = db.prepare("DELETE FROM readings WHERE id = ? AND installation_id = ?").run(req.params.readingId, id);
  if (!result.changes) return sendError(res, 404, "NOT_FOUND", "Reading not found");
  res.status(204).end();
});

app.use((req, res) => sendError(res, 404, "NOT_FOUND", "Route not found", { method: req.method, path: req.originalUrl }));

app.use((error, _req, res, _next) => {
  console.error(error);
  return sendError(res, 500, "INTERNAL_ERROR", "An unexpected server error occurred");
});

export default app;
