import { afterAll, beforeAll, describe, expect, test } from "@jest/globals";
import request from "supertest";
import app from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";

async function userToken(username, password) {
  const response = await request(app).post("/api/v1/auth/user-tokens").send({ username, password });
  expect(response.status).toBe(200);
  return response.body.accessToken;
}

describe("PostgreSQL API integration", () => {
  beforeAll(async () => prisma.$connect());
  afterAll(async () => prisma.$disconnect());

  test("requires authentication and scopes district reading access", async () => {
    const unauthenticated = await request(app).get("/api/v1/installations/1/readings");
    expect(unauthenticated.status).toBe(401);

    const token = await userToken("colombo-reader", process.env.SEED_DISTRICT_PASSWORD ?? "district-demo-password");
    const allowed = await request(app)
      .get("/api/v1/installations/1/readings?limit=2")
      .set("Authorization", `Bearer ${token}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.data).toHaveLength(2);
    expect(allowed.body.pagination.total).toBeGreaterThan(0);

    const denied = await request(app)
      .get("/api/v1/installations/2/readings?limit=1")
      .set("Authorization", `Bearer ${token}`);
    expect(denied.status).toBe(403);
  });

  test("ingests readings only for the device token's installation and returns 201/Location", async () => {
    const response = await request(app)
      .post("/api/v1/auth/device-tokens")
      .send({ meterId: "METER-SL-0001", deviceSecret: process.env.SEED_DEVICE_SECRET ?? "device-demo-secret-change-me" });
    expect(response.status).toBe(200);
    const token = response.body.accessToken;
    const timestamp = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const reading = { timestamp, powerKw: 1.2345, energyKwh: 1400.1234, voltageV: 230.1 };

    const created = await request(app)
      .post("/api/v1/installations/1/readings")
      .set("Authorization", `Bearer ${token}`)
      .send(reading);
    expect(created.status).toBe(201);
    expect(created.headers.location).toMatch(/\/readings\/\d+$/);

    const exactRetry = await request(app)
      .post("/api/v1/installations/1/readings")
      .set("Authorization", `Bearer ${token}`)
      .send(reading);
    expect(exactRetry.status).toBe(200);
    expect(exactRetry.body.id).toBe(created.body.id);

    const forbidden = await request(app)
      .post("/api/v1/installations/2/readings")
      .set("Authorization", `Bearer ${token}`)
      .send({ ...reading, timestamp: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString() });
    expect(forbidden.status).toBe(403);
  });
});
