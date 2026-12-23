import { entityTag, requireMatchingTag, sendConditional, serialize } from "../../src/utils/representation.js";

describe("HTTP representation helpers", () => {
  test("serializes decimals, dates, and bigints into JSON-safe values", () => {
    const decimal = { toNumber: () => 1.25 };
    expect(serialize({ value: decimal, id: 12n, at: new Date("2026-12-21T00:00:00.000Z") })).toEqual({
      value: 1.25,
      id: "12",
      at: "2026-12-21T00:00:00.000Z"
    });
  });

  test("generates stable representation tags", () => {
    expect(entityTag({ id: 2, name: "Kandy" })).toBe(entityTag({ id: 2, name: "Kandy" }));
    expect(entityTag({ id: 2, name: "Kandy" })).not.toBe(entityTag({ id: 3, name: "Kandy" }));
  });

  test("supports weak If-None-Match validators and rejects stale If-Match values", () => {
    const body = { id: 2 };
    const tag = entityTag(body);
    const res = {
      set: () => {},
      status(status) { this.statusCode = status; return this; },
      end() { this.ended = true; },
      json() { throw new Error("304 response must not have a body"); }
    };
    expect(sendConditional({ get: () => `W/${tag}` }, res, body)).toBe(true);
    expect(res.statusCode).toBe(304);
    expect(res.ended).toBe(true);
    expect(() => requireMatchingTag({ get: () => '"stale"' }, body)).toThrow("resource has changed");
  });
});
