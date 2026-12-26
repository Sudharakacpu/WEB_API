import openapi from "../../src/docs/openapi.js";

describe("OpenAPI contract", () => {
  test("uses OpenAPI 3.0 and includes required API surfaces", () => {
    expect(openapi.openapi).toBe("3.0.3");
    expect(openapi.paths["/api/v1/installations/{installationId}/readings"].get).toBeDefined();
    expect(openapi.paths["/api/v1/installations/{installationId}/readings"].post.security).toEqual([{ DeviceToken: [] }]);
    expect(openapi.paths["/api/v1/auth/user-tokens"]).toBeDefined();
    expect(openapi.paths["/api/v1/districts/{districtId}/summary"]).toBeDefined();
    expect(openapi.paths["/api/v1/districts"].get).toBeDefined();
    expect(openapi.paths["/api/v1/substations"].get).toBeDefined();
    expect(openapi.paths["/api/v1/provinces/{provinceId}/districts"].post).toBeDefined();
    expect(openapi.paths["/api/v1/districts/{districtId}/substations"].post).toBeDefined();
    expect(openapi.paths["/api/v1/substations/{substationId}/installations"].post).toBeDefined();
  });
});
