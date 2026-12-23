import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";

async function userToken(username, password) {
  const response = await request(app).post("/api/v1/auth/user-tokens").send({ username, password });
  assert.equal(response.status, 200);
  return response.body.accessToken;
}

describe("PostgreSQL API integration", () => {
  before(async () => {
    const databaseName = decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1));
    if (!databaseName.endsWith("_test")) {
      throw new Error("Integration tests require a separate PostgreSQL database whose name ends with _test");
    }
    await prisma.$connect();
  });
  after(async () => prisma.$disconnect());

  it("requires authentication and scopes district reading access", async () => {
    const unauthenticated = await request(app).get("/api/v1/installations/1/readings");
    assert.equal(unauthenticated.status, 401);

    const token = await userToken("colombo-reader", process.env.SEED_DISTRICT_PASSWORD ?? "district-demo-password");
    const allowed = await request(app)
      .get("/api/v1/installations/1/readings?limit=2")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(allowed.status, 200);
    assert.equal(allowed.body.data.length, 2);
    assert.ok(allowed.body.pagination.total > 0);

    const denied = await request(app)
      .get("/api/v1/installations/2/readings?limit=1")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(denied.status, 403);
  });

  it("ingests readings only for the device token's installation and returns 201/Location", async () => {
    const response = await request(app)
      .post("/api/v1/auth/device-tokens")
      .send({ meterId: "METER-SL-0001", deviceSecret: process.env.SEED_DEVICE_SECRET ?? "device-demo-secret-change-me" });
    assert.equal(response.status, 200);
    const token = response.body.accessToken;
    const timestamp = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const reading = { timestamp, powerKw: 1.2345, energyKwh: 1400.1234, voltageV: 230.1 };

    const created = await request(app)
      .post("/api/v1/installations/1/readings")
      .set("Authorization", `Bearer ${token}`)
      .send(reading);
    assert.equal(created.status, 201);
    assert.match(created.headers.location, /\/readings\/\d+$/);

    const exactRetry = await request(app)
      .post("/api/v1/installations/1/readings")
      .set("Authorization", `Bearer ${token}`)
      .send(reading);
    assert.equal(exactRetry.status, 200);
    assert.equal(exactRetry.body.id, created.body.id);

    const forbidden = await request(app)
      .post("/api/v1/installations/2/readings")
      .set("Authorization", `Bearer ${token}`)
      .send({ ...reading, timestamp: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString() });
    assert.equal(forbidden.status, 403);
  });
});
