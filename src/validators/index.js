import { z } from "zod";

const name = z.string().trim().min(1).max(120);
const code = z.string().trim().min(1).max(24);
const positiveInt = z.coerce.number().int().positive();
const nonnegative = z.coerce.number().finite().min(0);

export const userLoginSchema = z.object({
  username: z.string().trim().min(1).max(80),
  password: z.string().min(1).max(200)
}).strict();

export const deviceLoginSchema = z.object({
  meterId: z.string().trim().min(1).max(100),
  deviceSecret: z.string().min(1).max(200)
}).strict();

export const provinceSchema = z.object({ name, code }).strict();
export const districtSchema = z.object({ provinceId: positiveInt, name, code }).strict();
export const substationSchema = z.object({
  districtId: positiveInt,
  name,
  code,
  capacityKw: nonnegative
}).strict();
export const installationSchema = z.object({
  substationId: positiveInt,
  name,
  meterId: z.string().trim().min(1).max(100),
  deviceSecret: z.string().min(16).max(200),
  capacityKw: nonnegative,
  active: z.boolean().default(true)
}).strict();
export const installationUpdateSchema = z.object({
  name: name.optional(),
  capacityKw: nonnegative.optional(),
  active: z.boolean().optional()
}).strict().refine((value) => Object.keys(value).length > 0, "Provide at least one field");

export const readingSchema = z.object({
  timestamp: z.string().datetime({ offset: true }),
  powerKw: nonnegative,
  energyKwh: nonnegative,
  voltageV: nonnegative
}).strict();

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  sort: z.enum(["timestamp_asc", "timestamp_desc"]).default("timestamp_desc"),
  provinceId: positiveInt.optional(),
  districtId: positiveInt.optional(),
  substationId: positiveInt.optional(),
  installationId: positiveInt.optional()
}).strict().refine((value) => !value.from || !value.to || Date.parse(value.from) <= Date.parse(value.to), {
  message: "from must be earlier than or equal to to",
  path: ["from"]
});

export function parse(schema, value) {
  return schema.parse(value);
}
