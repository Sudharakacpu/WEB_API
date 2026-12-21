import { describe, expect, test } from "@jest/globals";
import { entityTag, serialize } from "../../src/utils/representation.js";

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
});
