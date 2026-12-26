import { randomUUID } from "node:crypto";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import pinoHttp from "pino-http";
import swaggerUi from "swagger-ui-express";
import { prisma } from "./config/prisma.js";
import { env } from "./config/env.js";
import { authenticate, authorize, issueToken } from "./middleware/auth.js";
import { AppError, errorHandler, notFoundHandler } from "./utils/errors.js";
import { entityTag, requireMatchingTag, sendConditional, serialize } from "./utils/representation.js";
import { hashSecret, verifySecret } from "./utils/passwords.js";
import { parse, userLoginSchema, deviceLoginSchema, provinceSchema, districtSchema, substationSchema, installationSchema, installationUpdateSchema, readingSchema, paginationSchema } from "./validators/index.js";
import openapi from "./docs/openapi.js";

const app = express();
const readRoles = ["NATIONAL", "PROVINCE", "DISTRICT"];
const metadataRoles = [...readRoles, "METADATA_ADMIN"];
const apiUser = authenticate("user");
const apiDevice = authenticate("device");
const adminOnly = [apiUser, authorize("METADATA_ADMIN")];
const readingSelect = {
  id: true,
  installationId: true,
  timestamp: true,
  powerKw: true,
  energyKwh: true,
  voltageV: true,
  createdAt: true
};
const installationSelect = {
  id: true,
  substationId: true,
  name: true,
  meterId: true,
  revision: true,
  capacityKw: true,
  active: true,
  createdAt: true,
  updatedAt: true
};
const provinceSelect = { id: true, name: true, code: true, revision: true, createdAt: true, updatedAt: true };
const districtSelect = { id: true, provinceId: true, name: true, code: true, revision: true, createdAt: true, updatedAt: true };
const substationSelect = { id: true, districtId: true, name: true, code: true, capacityKw: true, revision: true, createdAt: true, updatedAt: true };

app.disable("x-powered-by");
app.set("trust proxy", env.NODE_ENV === "production" ? 1 : false);
app.use(pinoHttp({
  genReqId(req, res) {
    const candidate = req.get("X-Request-Id");
    const id = candidate && /^[a-zA-Z0-9._-]{1,100}$/.test(candidate) ? candidate : randomUUID();
    res.setHeader("X-Request-Id", id);
    return id;
  },
  redact: ["req.headers.authorization", "req.headers.cookie"]
}));
app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGIN.split(",").map((origin) => origin.trim()), credentials: false }));
app.use(express.json({ limit: "64kb", type: "application/json" }));
app.use("/api/v1", (req, _res, next) => {
  if (!req.accepts("application/json")) {
    return next(new AppError(406, "NOT_ACCEPTABLE", "This API only serves JSON representations"));
  }
  const hasBody = Number(req.get("Content-Length")) > 0 || Boolean(req.get("Transfer-Encoding"));
  if (hasBody && !req.is("application/json")) {
    return next(new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Request bodies must use application/json"));
  }
  next();
});
app.use(rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => env.NODE_ENV === "test"
}));

function assertId(value, resource = "resource") {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new AppError(400, "INVALID_ID", `${resource} id must be a positive integer`);
  return id;
}

function sendResource(res, value) {
  const body = serialize(value);
  res.set("ETag", entityTag(body));
  res.json(body);
}

function scopeDistrict(principal) {
  if (principal.role === "DISTRICT") return { id: principal.districtId };
  if (principal.role === "PROVINCE") return { provinceId: principal.provinceId };
  return {};
}

function districtWhere(principal, districtId) {
  const scope = scopeDistrict(principal);
  if (principal.role === "DISTRICT" && districtId !== undefined && districtId !== principal.districtId) {
    throw new AppError(403, "FORBIDDEN_JURISDICTION", "Outside your district");
  }
  if (principal.role === "PROVINCE" && districtId !== undefined) {
    return { id: districtId, provinceId: principal.provinceId };
  }
  return { ...scope, ...(districtId === undefined ? {} : { id: districtId }) };
}

function installationScope(principal) {
  if (principal.role === "DISTRICT") {
    return { substation: { is: { district: { is: { id: principal.districtId } } } } };
  }
  if (principal.role === "PROVINCE") {
    return { substation: { is: { district: { is: { provinceId: principal.provinceId } } } } };
  }
  return {};
}

function readingScope(principal, filters = {}) {
  const district = {
    ...scopeDistrict(principal),
    ...(filters.districtId === undefined ? {} : { id: filters.districtId }),
    ...(filters.provinceId === undefined ? {} : { provinceId: filters.provinceId })
  };
  if (principal.role === "DISTRICT" && filters.districtId !== undefined && filters.districtId !== principal.districtId) {
    throw new AppError(403, "FORBIDDEN_JURISDICTION", "Outside your district");
  }
  if (principal.role === "PROVINCE" && filters.provinceId !== undefined && filters.provinceId !== principal.provinceId) {
    throw new AppError(403, "FORBIDDEN_JURISDICTION", "Outside your province");
  }
  const substation = {
    ...(filters.substationId === undefined ? {} : { id: filters.substationId }),
    district: { is: district }
  };
  const installation = {
    ...(filters.installationId === undefined ? {} : { id: filters.installationId }),
    substation: { is: substation }
  };
  return {
    ...(filters.from || filters.to ? {
      timestamp: {
        ...(filters.from ? { gte: new Date(filters.from) } : {}),
        ...(filters.to ? { lte: new Date(filters.to) } : {})
      }
    } : {}),
    installation: { is: installation }
  };
}

async function assertCanReadInstallation(principal, id) {
  const row = await prisma.solarInstallation.findFirst({
    where: { id, ...installationScope(principal) },
    select: { id: true }
  });
  if (!row) {
    const exists = await prisma.solarInstallation.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new AppError(404, "NOT_FOUND", "Installation not found");
    throw new AppError(403, "FORBIDDEN_JURISDICTION", "Outside your jurisdiction");
  }
}

async function assertAdminMatch(req, model, id, select) {
  const current = await model.findUnique({ where: { id }, select });
  if (!current) throw new AppError(404, "NOT_FOUND", "Resource not found");
  requireMatchingTag(req, current);
  return current;
}

function pageLinks(req, page, limit, total) {
  const urlFor = (nextPage) => {
    const query = new URLSearchParams(req.query);
    query.set("page", String(nextPage));
    query.set("limit", String(limit));
    return `${req.baseUrl}${req.path}?${query.toString()}`;
  };
  return {
    page,
    limit,
    total,
    next: page * limit < total ? urlFor(page + 1) : null,
    previous: page > 1 ? urlFor(page - 1) : null
  };
}

app.get("/healthz", (_req, res) => res.status(200).json({ status: "ok" }));
app.get("/readyz", async (_req, res, next) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: "ready", database: "connected" });
  } catch (error) {
    next(new AppError(503, "NOT_READY", "Database is unavailable"));
  }
});

app.get("/openapi.json", (_req, res) => res.json(openapi));
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openapi, { explorer: true }));
app.get("/api/v1", (_req, res) => res.json({
  name: "SLSEA Real-Time Solar Generation API",
  version: "1.0.0",
  links: { provinces: "/api/v1/provinces", readings: "/api/v1/readings", documentation: "/api-docs/" }
}));

app.post("/api/v1/auth/user-tokens", async (req, res) => {
  const input = parse(userLoginSchema, req.body);
  const user = await prisma.user.findUnique({ where: { username: input.username } });
  if (!user?.active || !(await verifySecret(input.password, user.passwordHash))) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Username or password is incorrect");
  }
  res.status(200).json({ accessToken: issueToken(user.id, "user"), tokenType: "Bearer", expiresIn: env.JWT_EXPIRES_IN });
});

app.post("/api/v1/auth/device-tokens", async (req, res) => {
  const input = parse(deviceLoginSchema, req.body);
  const installation = await prisma.solarInstallation.findUnique({ where: { meterId: input.meterId } });
  if (!installation?.active || !(await verifySecret(input.deviceSecret, installation.deviceSecretHash))) {
    throw new AppError(401, "INVALID_DEVICE_CREDENTIALS", "Meter ID or device secret is incorrect");
  }
  res.status(200).json({ accessToken: issueToken(installation.id, "device"), tokenType: "Bearer", expiresIn: env.JWT_EXPIRES_IN });
});

app.get("/api/v1/provinces", apiUser, authorize(...metadataRoles), async (req, res) => {
  const where = req.principal.role === "PROVINCE"
    ? { id: req.principal.provinceId }
    : req.principal.role === "DISTRICT"
      ? { id: req.principal.provinceId }
      : {};
  const rows = await prisma.province.findMany({ where, orderBy: { name: "asc" }, select: provinceSelect });
  sendConditional(req, res, { data: rows, count: rows.length });
});

app.post("/api/v1/provinces", ...adminOnly, async (req, res) => {
  const input = parse(provinceSchema, req.body);
  const row = await prisma.province.create({ data: input, select: provinceSelect });
  res.location(`/api/v1/provinces/${row.id}`).status(201);
  sendResource(res, row);
});

app.get("/api/v1/provinces/:provinceId", apiUser, authorize(...metadataRoles), async (req, res) => {
  const id = assertId(req.params.provinceId, "Province");
  if (req.principal.role === "PROVINCE" && id !== req.principal.provinceId) throw new AppError(403, "FORBIDDEN_JURISDICTION", "Outside your province");
  if (req.principal.role === "DISTRICT" && id !== req.principal.provinceId) throw new AppError(403, "FORBIDDEN_JURISDICTION", "Outside your jurisdiction");
  const row = await prisma.province.findUnique({ where: { id }, select: provinceSelect });
  if (!row) throw new AppError(404, "NOT_FOUND", "Province not found");
  sendConditional(req, res, row);
});

app.put("/api/v1/provinces/:provinceId", ...adminOnly, async (req, res) => {
  const id = assertId(req.params.provinceId, "Province");
  const input = parse(provinceSchema, req.body);
  const current = await assertAdminMatch(req, prisma.province, id, provinceSelect);
  const result = await prisma.province.updateMany({ where: { id, revision: current.revision }, data: { ...input, revision: { increment: 1 } } });
  if (!result.count) throw new AppError(412, "PRECONDITION_FAILED", "The resource has changed; retrieve it and retry");
  const updated = await prisma.province.findUnique({ where: { id }, select: provinceSelect });
  sendConditional(req, res, updated);
});

app.delete("/api/v1/provinces/:provinceId", ...adminOnly, async (req, res) => {
  const id = assertId(req.params.provinceId, "Province");
  const current = await assertAdminMatch(req, prisma.province, id, provinceSelect);
  const result = await prisma.province.deleteMany({ where: { id, revision: current.revision } });
  if (!result.count) throw new AppError(412, "PRECONDITION_FAILED", "The resource has changed; retrieve it and retry");
  res.status(204).end();
});

app.get("/api/v1/provinces/:provinceId/districts", apiUser, authorize(...metadataRoles), async (req, res) => {
  const provinceId = assertId(req.params.provinceId, "Province");
  if (["PROVINCE", "DISTRICT"].includes(req.principal.role) && provinceId !== req.principal.provinceId) {
    throw new AppError(403, "FORBIDDEN_JURISDICTION", "Outside your jurisdiction");
  }
  const rows = await prisma.district.findMany({
    where: { provinceId, ...(req.principal.role === "DISTRICT" ? { id: req.principal.districtId } : {}) },
    orderBy: { name: "asc" },
    select: districtSelect
  });
  sendConditional(req, res, { data: rows, count: rows.length });
});

app.get("/api/v1/districts", apiUser, authorize(...metadataRoles), async (req, res) => {
  const where = req.principal.role === "DISTRICT"
    ? { id: req.principal.districtId }
    : req.principal.role === "PROVINCE"
      ? { provinceId: req.principal.provinceId }
      : {};
  const rows = await prisma.district.findMany({ where, orderBy: { name: "asc" }, select: districtSelect });
  sendConditional(req, res, { data: rows, count: rows.length });
});

app.post("/api/v1/districts", ...adminOnly, async (req, res) => {
  const input = parse(districtSchema, req.body);
  if (!(await prisma.province.findUnique({ where: { id: input.provinceId }, select: { id: true } }))) {
    throw new AppError(404, "NOT_FOUND", "Province not found");
  }
  const row = await prisma.district.create({ data: input, select: districtSelect });
  res.location(`/api/v1/districts/${row.id}`).status(201);
  sendResource(res, row);
});

app.post("/api/v1/provinces/:provinceId/districts", ...adminOnly, async (req, res) => {
  const provinceId = assertId(req.params.provinceId, "Province");
  const input = parse(districtSchema, req.body);
  if (input.provinceId !== provinceId) {
    throw new AppError(400, "PARENT_MISMATCH", "provinceId must match the province in the URI");
  }
  if (!(await prisma.province.findUnique({ where: { id: provinceId }, select: { id: true } }))) {
    throw new AppError(404, "NOT_FOUND", "Province not found");
  }
  const row = await prisma.district.create({ data: input, select: districtSelect });
  res.location(`/api/v1/districts/${row.id}`).status(201);
  sendResource(res, row);
});

app.get("/api/v1/districts/:districtId", apiUser, authorize(...metadataRoles), async (req, res) => {
  const id = assertId(req.params.districtId, "District");
  const row = await prisma.district.findFirst({ where: districtWhere(req.principal, id), select: districtSelect });
  if (!row) throw new AppError(404, "NOT_FOUND", "District not found");
  sendConditional(req, res, row);
});

app.put("/api/v1/districts/:districtId", ...adminOnly, async (req, res) => {
  const id = assertId(req.params.districtId, "District");
  const input = parse(districtSchema, req.body);
  const current = await assertAdminMatch(req, prisma.district, id, districtSelect);
  if (input.provinceId !== current.provinceId) {
    throw new AppError(409, "GEOGRAPHIC_REASSIGNMENT_NOT_SUPPORTED", "District reassignment is not supported");
  }
  const { provinceId: _provinceId, ...data } = input;
  const result = await prisma.district.updateMany({ where: { id, revision: current.revision }, data: { ...data, revision: { increment: 1 } } });
  if (!result.count) throw new AppError(412, "PRECONDITION_FAILED", "The resource has changed; retrieve it and retry");
  const updated = await prisma.district.findUnique({ where: { id }, select: districtSelect });
  sendConditional(req, res, updated);
});

app.delete("/api/v1/districts/:districtId", ...adminOnly, async (req, res) => {
  const id = assertId(req.params.districtId, "District");
  const current = await assertAdminMatch(req, prisma.district, id, districtSelect);
  const result = await prisma.district.deleteMany({ where: { id, revision: current.revision } });
  if (!result.count) throw new AppError(412, "PRECONDITION_FAILED", "The resource has changed; retrieve it and retry");
  res.status(204).end();
});

app.get("/api/v1/districts/:districtId/substations", apiUser, authorize(...metadataRoles), async (req, res) => {
  const districtId = assertId(req.params.districtId, "District");
  const district = await prisma.district.findFirst({ where: districtWhere(req.principal, districtId), select: { id: true } });
  if (!district) throw new AppError(404, "NOT_FOUND", "District not found");
  const rows = await prisma.substation.findMany({ where: { districtId }, orderBy: { name: "asc" }, select: substationSelect });
  sendConditional(req, res, { data: rows, count: rows.length });
});

app.get("/api/v1/substations", apiUser, authorize(...metadataRoles), async (req, res) => {
  const where = req.principal.role === "DISTRICT"
    ? { districtId: req.principal.districtId }
    : req.principal.role === "PROVINCE"
      ? { district: { is: { provinceId: req.principal.provinceId } } }
      : {};
  const rows = await prisma.substation.findMany({ where, orderBy: { name: "asc" }, select: substationSelect });
  sendConditional(req, res, { data: rows, count: rows.length });
});

app.post("/api/v1/substations", ...adminOnly, async (req, res) => {
  const input = parse(substationSchema, req.body);
  if (!(await prisma.district.findUnique({ where: { id: input.districtId }, select: { id: true } }))) {
    throw new AppError(404, "NOT_FOUND", "District not found");
  }
  const row = await prisma.substation.create({ data: input, select: substationSelect });
  res.location(`/api/v1/substations/${row.id}`).status(201);
  sendResource(res, row);
});

app.post("/api/v1/districts/:districtId/substations", ...adminOnly, async (req, res) => {
  const districtId = assertId(req.params.districtId, "District");
  const input = parse(substationSchema, req.body);
  if (input.districtId !== districtId) {
    throw new AppError(400, "PARENT_MISMATCH", "districtId must match the district in the URI");
  }
  if (!(await prisma.district.findUnique({ where: { id: districtId }, select: { id: true } }))) {
    throw new AppError(404, "NOT_FOUND", "District not found");
  }
  const row = await prisma.substation.create({ data: input, select: substationSelect });
  res.location(`/api/v1/substations/${row.id}`).status(201);
  sendResource(res, row);
});

app.get("/api/v1/substations/:substationId", apiUser, authorize(...metadataRoles), async (req, res) => {
  const id = assertId(req.params.substationId, "Substation");
  const row = await prisma.substation.findFirst({
    where: { id, district: { is: districtWhere(req.principal) } },
    select: substationSelect
  });
  if (!row) throw new AppError(404, "NOT_FOUND", "Substation not found");
  sendConditional(req, res, row);
});

app.put("/api/v1/substations/:substationId", ...adminOnly, async (req, res) => {
  const id = assertId(req.params.substationId, "Substation");
  const input = parse(substationSchema, req.body);
  const current = await assertAdminMatch(req, prisma.substation, id, substationSelect);
  if (input.districtId !== current.districtId) {
    throw new AppError(409, "GEOGRAPHIC_REASSIGNMENT_NOT_SUPPORTED", "Substation reassignment is not supported");
  }
  const { districtId: _districtId, ...data } = input;
  const result = await prisma.substation.updateMany({ where: { id, revision: current.revision }, data: { ...data, revision: { increment: 1 } } });
  if (!result.count) throw new AppError(412, "PRECONDITION_FAILED", "The resource has changed; retrieve it and retry");
  const updated = await prisma.substation.findUnique({ where: { id }, select: substationSelect });
  sendConditional(req, res, updated);
});

app.delete("/api/v1/substations/:substationId", ...adminOnly, async (req, res) => {
  const id = assertId(req.params.substationId, "Substation");
  const current = await assertAdminMatch(req, prisma.substation, id, substationSelect);
  const result = await prisma.substation.deleteMany({ where: { id, revision: current.revision } });
  if (!result.count) throw new AppError(412, "PRECONDITION_FAILED", "The resource has changed; retrieve it and retry");
  res.status(204).end();
});

app.get("/api/v1/installations", apiUser, authorize(...metadataRoles), async (req, res) => {
  const where = {
    ...installationScope(req.principal),
    ...(req.principal.role === "METADATA_ADMIN" ? {} : {})
  };
  const rows = await prisma.solarInstallation.findMany({
    where,
    orderBy: { id: "asc" },
    select: installationSelect
  });
  sendConditional(req, res, { data: rows, count: rows.length });
});

app.get("/api/v1/substations/:substationId/installations", apiUser, authorize(...metadataRoles), async (req, res) => {
  const substationId = assertId(req.params.substationId, "Substation");
  const substation = await prisma.substation.findFirst({
    where: { id: substationId, district: { is: districtWhere(req.principal) } },
    select: { id: true }
  });
  if (!substation) throw new AppError(404, "NOT_FOUND", "Substation not found");
  const where = {
    substationId,
    ...installationScope(req.principal)
  };
  const rows = await prisma.solarInstallation.findMany({ where, orderBy: { id: "asc" }, select: installationSelect });
  sendConditional(req, res, { data: rows, count: rows.length });
});

app.post("/api/v1/installations", ...adminOnly, async (req, res) => {
  const input = parse(installationSchema, req.body);
  if (!(await prisma.substation.findUnique({ where: { id: input.substationId }, select: { id: true } }))) {
    throw new AppError(404, "NOT_FOUND", "Substation not found");
  }
  const { deviceSecret, ...data } = input;
  const row = await prisma.solarInstallation.create({
    data: { ...data, deviceSecretHash: await hashSecret(deviceSecret) },
    select: installationSelect
  });
  res.location(`/api/v1/installations/${row.id}`).status(201);
  sendResource(res, row);
});

app.post("/api/v1/substations/:substationId/installations", ...adminOnly, async (req, res) => {
  const substationId = assertId(req.params.substationId, "Substation");
  const input = parse(installationSchema, req.body);
  if (input.substationId !== substationId) {
    throw new AppError(400, "PARENT_MISMATCH", "substationId must match the substation in the URI");
  }
  if (!(await prisma.substation.findUnique({ where: { id: substationId }, select: { id: true } }))) {
    throw new AppError(404, "NOT_FOUND", "Substation not found");
  }
  const { deviceSecret, ...data } = input;
  const row = await prisma.solarInstallation.create({
    data: { ...data, deviceSecretHash: await hashSecret(deviceSecret) },
    select: installationSelect
  });
  res.location(`/api/v1/installations/${row.id}`).status(201);
  sendResource(res, row);
});

app.get("/api/v1/installations/:installationId", apiUser, authorize(...metadataRoles), async (req, res) => {
  const id = assertId(req.params.installationId, "Installation");
  const row = await prisma.solarInstallation.findFirst({
    where: { id, ...installationScope(req.principal) },
    select: installationSelect
  });
  if (!row) throw new AppError(404, "NOT_FOUND", "Installation not found");
  sendConditional(req, res, row);
});

app.get("/api/v1/installations/:installationId/composite", apiUser, authorize(...readRoles), async (req, res) => {
  const id = assertId(req.params.installationId, "Installation");
  await assertCanReadInstallation(req.principal, id);
  const row = await prisma.solarInstallation.findUnique({
    where: { id },
    select: {
      ...installationSelect,
      substation: {
        select: {
          ...substationSelect,
          district: {
            select: {
              ...districtSelect,
              province: { select: provinceSelect }
            }
          }
        }
      },
      readings: { orderBy: { timestamp: "desc" }, take: 1, select: readingSelect }
    }
  });
  sendConditional(req, res, {
    installation: { ...row, substation: undefined, readings: undefined },
    substation: row.substation,
    district: row.substation.district,
    province: row.substation.district.province,
    latestReading: row.readings[0] ?? null
  });
});

app.patch("/api/v1/installations/:installationId", ...adminOnly, async (req, res) => {
  const id = assertId(req.params.installationId, "Installation");
  const input = parse(installationUpdateSchema, req.body);
  const current = await assertAdminMatch(req, prisma.solarInstallation, id, installationSelect);
  const result = await prisma.solarInstallation.updateMany({ where: { id, revision: current.revision }, data: { ...input, revision: { increment: 1 } } });
  if (!result.count) throw new AppError(412, "PRECONDITION_FAILED", "The resource has changed; retrieve it and retry");
  const updated = await prisma.solarInstallation.findUnique({ where: { id }, select: installationSelect });
  sendConditional(req, res, updated);
});

app.delete("/api/v1/installations/:installationId", ...adminOnly, (_req, _res, next) => {
  next(new AppError(409, "DEACTIVATE_INSTEAD", "Deactivate an installation to preserve its reading history"));
});

app.get("/api/v1/installations/:installationId/last-reading", apiUser, authorize(...readRoles), async (req, res) => {
  const installationId = assertId(req.params.installationId, "Installation");
  await assertCanReadInstallation(req.principal, installationId);
  const reading = await prisma.generationReading.findFirst({
    where: { installationId },
    orderBy: { timestamp: "desc" },
    select: readingSelect
  });
  if (!reading) throw new AppError(404, "READING_NOT_FOUND", "No readings exist for this installation");
  sendConditional(req, res, reading);
});

async function listReadings(req, res, installationId) {
  const filters = parse(paginationSchema, req.query);
  if (installationId !== undefined) {
    await assertCanReadInstallation(req.principal, installationId);
  }
  const where = readingScope(req.principal, { ...filters, ...(installationId ? { installationId } : {}) });
  const orderBy = { timestamp: filters.sort === "timestamp_asc" ? "asc" : "desc" };
  const skip = (filters.page - 1) * filters.limit;
  const [total, rows] = await prisma.$transaction([
    prisma.generationReading.count({ where }),
    prisma.generationReading.findMany({ where, orderBy: [orderBy, { id: "desc" }], skip, take: filters.limit, select: readingSelect })
  ]);
  const response = {
    data: rows,
    pagination: pageLinks(req, filters.page, filters.limit, total)
  };
  sendConditional(req, res, response);
}

app.get("/api/v1/readings", apiUser, authorize(...readRoles), async (req, res) => listReadings(req, res));
app.get("/api/v1/installations/:installationId/readings", apiUser, authorize(...readRoles), async (req, res) => {
  await listReadings(req, res, assertId(req.params.installationId, "Installation"));
});

app.post("/api/v1/installations/:installationId/readings", apiDevice, async (req, res) => {
  const installationId = assertId(req.params.installationId, "Installation");
  if (req.principal.installationId !== installationId) {
    throw new AppError(403, "DEVICE_INSTALLATION_MISMATCH", "A device may ingest readings for its own installation only");
  }
  const input = parse(readingSchema, req.body);
  const unique = { installationId_timestamp: { installationId, timestamp: new Date(input.timestamp) } };
  const existing = await prisma.generationReading.findUnique({ where: unique, select: readingSelect });
  if (existing) {
    const isExactRetry = Number(existing.powerKw) === input.powerKw
      && Number(existing.energyKwh) === input.energyKwh
      && Number(existing.voltageV) === input.voltageV;
    if (!isExactRetry) throw new AppError(409, "READING_CONFLICT", "A reading with this timestamp already exists with different values");
    res.location(`/api/v1/installations/${installationId}/readings/${existing.id}`);
    return sendResource(res.status(200), existing);
  }
  const reading = await prisma.generationReading.create({
    data: { installationId, ...input, timestamp: new Date(input.timestamp) },
    select: readingSelect
  });
  res.location(`/api/v1/installations/${installationId}/readings/${reading.id}`);
  sendResource(res.status(201), reading);
});

app.get("/api/v1/installations/:installationId/readings/:readingId", apiUser, authorize(...readRoles), async (req, res) => {
  const installationId = assertId(req.params.installationId, "Installation");
  const readingId = BigInt(assertId(req.params.readingId, "Reading"));
  await assertCanReadInstallation(req.principal, installationId);
  const row = await prisma.generationReading.findFirst({
    where: { id: readingId, installationId },
    select: readingSelect
  });
  if (!row) throw new AppError(404, "NOT_FOUND", "Reading not found");
  sendConditional(req, res, row);
});

app.get("/api/v1/districts/:districtId/summary", apiUser, authorize(...readRoles), async (req, res) => {
  const districtId = assertId(req.params.districtId, "District");
  const district = await prisma.district.findFirst({
    where: districtWhere(req.principal, districtId),
    select: { id: true, name: true }
  });
  if (!district) throw new AppError(404, "NOT_FOUND", "District not found");
  const installations = await prisma.solarInstallation.findMany({
    where: { active: true, substation: { is: { districtId } } },
    select: { id: true }
  });
  const ids = installations.map(({ id }) => id);
  const now = new Date();
  const sriLankaNow = new Date(now.getTime() + 330 * 60 * 1000);
  const today = new Date(Date.UTC(
    sriLankaNow.getUTCFullYear(),
    sriLankaNow.getUTCMonth(),
    sriLankaNow.getUTCDate()
  ) - 330 * 60 * 1000);
  const previousWindow = new Date(today.getTime() - 15 * 60 * 1000);
  const [latestRows, dayRows] = ids.length ? await Promise.all([
    prisma.generationReading.findMany({
      where: { installationId: { in: ids } },
      orderBy: { timestamp: "desc" },
      distinct: ["installationId"],
      select: { installationId: true, timestamp: true, powerKw: true }
    }),
    prisma.generationReading.findMany({
      where: { installationId: { in: ids }, timestamp: { gte: previousWindow } },
      orderBy: [{ installationId: "asc" }, { timestamp: "asc" }],
      select: { installationId: true, timestamp: true, energyKwh: true }
    })
  ]) : [[], []];

  const currentPowerKw = latestRows.reduce((sum, row) => sum + Number(row.powerKw), 0);
  const freshAfter = now.getTime() - 30 * 60 * 1000;
  const freshInstallations = latestRows.filter((row) => row.timestamp.getTime() >= freshAfter).length;
  const groupedEnergy = new Map();
  for (const row of dayRows) {
    const group = groupedEnergy.get(row.installationId) ?? [];
    group.push(row);
    groupedEnergy.set(row.installationId, group);
  }
  let observedDailyEnergyKwh = 0;
  for (const readings of groupedEnergy.values()) {
    const beforeMidnight = readings.find((row) => row.timestamp < today);
    const currentDay = readings.filter((row) => row.timestamp >= today);
    if (currentDay.length) {
      const startEnergy = beforeMidnight?.energyKwh ?? currentDay[0].energyKwh;
      observedDailyEnergyKwh += Number(currentDay.at(-1).energyKwh) - Number(startEnergy);
    }
  }
  sendConditional(req, res, {
    districtId,
    districtName: district.name,
    activeInstallations: ids.length,
    reportingInstallations: latestRows.length,
    freshInstallations,
    coveragePercent: ids.length ? Math.round((freshInstallations / ids.length) * 10000) / 100 : 0,
    currentTotalPowerKw: Math.round(currentPowerKw * 10000) / 10000,
    observedDailyEnergyKwh: Math.round(observedDailyEnergyKwh * 10000) / 10000
  });
});

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
