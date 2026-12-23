import { createHash } from "node:crypto";
import { AppError } from "./errors.js";

export function serialize(value) {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value.toNumber === "function") return value.toNumber();
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serialize(item)]));
  }
  return value;
}

export function entityTag(value) {
  const body = JSON.stringify(serialize(value));
  const hash = createHash("sha256").update(body).digest("base64url");
  return `"${hash}"`;
}

function tagsMatch(headerValue, current, weak = false) {
  if (!headerValue) return false;
  const normalize = (tag) => weak ? tag.trim().replace(/^W\//, "") : tag.trim();
  return headerValue.split(",").some((tag) => tag.trim() === "*" || normalize(tag) === normalize(current));
}

export function sendConditional(req, res, value) {
  const body = serialize(value);
  const tag = entityTag(body);
  res.set("ETag", tag);
  res.set("Cache-Control", "private, no-cache");
  if (tagsMatch(req.get("If-None-Match"), tag, true)) {
    res.status(304).end();
    return true;
  }
  res.json(body);
  return false;
}

export function requireMatchingTag(req, current) {
  const provided = req.get("If-Match");
  if (!provided) throw new AppError(428, "PRECONDITION_REQUIRED", "If-Match is required for metadata updates");
  if (!tagsMatch(provided, entityTag(current))) {
    throw new AppError(412, "PRECONDITION_FAILED", "The resource has changed; retrieve it and retry");
  }
}
