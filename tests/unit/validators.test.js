import { paginationSchema, readingSchema, userLoginSchema } from "../../src/validators/index.js";

describe("request schemas", () => {
  test("rejects negative values and unexpected reading properties", () => {
    expect(readingSchema.safeParse({
      timestamp: "2026-12-21T10:00:00.000Z",
      powerKw: -1,
      energyKwh: 2,
      voltageV: 230,
      privileged: true
    }).success).toBe(false);
  });

  test("applies safe reading pagination defaults", () => {
    expect(paginationSchema.parse({})).toMatchObject({
      page: 1,
      limit: 100,
      sort: "timestamp_desc"
    });
  });

  test("rejects invalid time windows", () => {
    expect(paginationSchema.safeParse({
      from: "2026-12-22T00:00:00Z",
      to: "2026-12-21T00:00:00Z"
    }).success).toBe(false);
  });

  test("compares timestamps by instant when offsets differ", () => {
    expect(paginationSchema.safeParse({
      from: "2026-12-21T01:00:00+02:00",
      to: "2026-12-21T00:00:00Z"
    }).success).toBe(true);
  });

  test("rejects unknown login properties", () => {
    expect(userLoginSchema.safeParse({ username: "reader", password: "pass", role: "NATIONAL" }).success).toBe(false);
  });
});
