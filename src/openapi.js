const openapi = {
  openapi: "3.0.3",
  info: {
    title: "SLSEA Real-Time Solar Generation API",
    version: "1.0.0",
    description: "REST API for Sri Lankan solar generation readings"
  },
  servers: [{ url: "/" }],
  components: {
    securitySchemes: {
      ApiKeyAuth: { type: "apiKey", in: "header", name: "X-API-Key" },
      DeviceKeyAuth: { type: "apiKey", in: "header", name: "X-Device-Key" }
    },
    schemas: {
      Error: {
        type: "object",
        required: ["code", "message"],
        properties: {
          code: { type: "string" },
          message: { type: "string" },
          detail: { type: "object" }
        }
      },
      Province: {
        type: "object",
        properties: { id: { type: "integer" }, name: { type: "string" }, code: { type: "string" }, updated_at: { type: "string", format: "date-time" } }
      },
      District: {
        type: "object",
        properties: { id: { type: "integer" }, province_id: { type: "integer" }, name: { type: "string" }, code: { type: "string" } }
      },
      Substation: {
        type: "object",
        properties: { id: { type: "integer" }, district_id: { type: "integer" }, name: { type: "string" }, code: { type: "string" }, capacity_kw: { type: "number" } }
      },
      Installation: {
        type: "object",
        properties: { id: { type: "integer" }, substation_id: { type: "integer" }, name: { type: "string" }, meter_id: { type: "string" }, capacity_kw: { type: "number" }, status: { type: "string" } }
      },
      Reading: {
        type: "object",
        required: ["timestamp", "power_kw", "energy_kwh", "voltage_v"],
        properties: {
          id: { type: "integer" },
          installation_id: { type: "integer" },
          timestamp: { type: "string", format: "date-time" },
          power_kw: { type: "number" },
          energy_kwh: { type: "number" },
          voltage_v: { type: "number" }
        }
      }
    }
  },
  paths: {
    "/api/v1/provinces": {
      get: { tags: ["Hierarchy"], security: [{ ApiKeyAuth: [] }], responses: { "200": { description: "Provinces" } } },
      post: { tags: ["Hierarchy"], requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Province" } } } }, responses: { "201": { description: "Created" } } }
    },
    "/api/v1/provinces/{provinceId}/districts": {
      get: { tags: ["Hierarchy"], security: [{ ApiKeyAuth: [] }], parameters: [{ name: "provinceId", in: "path", required: true, schema: { type: "integer" } }], responses: { "200": { description: "Districts" } } }
    },
    "/api/v1/districts": {
      post: { tags: ["Hierarchy"], requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/District" } } } }, responses: { "201": { description: "Created" } } }
    },
    "/api/v1/districts/{districtId}/substations": {
      get: { tags: ["Hierarchy"], security: [{ ApiKeyAuth: [] }], parameters: [{ name: "districtId", in: "path", required: true, schema: { type: "integer" } }], responses: { "200": { description: "Substations" } } }
    },
    "/api/v1/substations": {
      post: { tags: ["Hierarchy"], requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Substation" } } } }, responses: { "201": { description: "Created" } } }
    },
    "/api/v1/substations/{substationId}/installations": {
      get: { tags: ["Installations"], security: [{ ApiKeyAuth: [] }], parameters: [{ name: "substationId", in: "path", required: true, schema: { type: "integer" } }], responses: { "200": { description: "Installations" } } }
    },
    "/api/v1/installations": {
      post: { tags: ["Installations"], requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Installation" } } } }, responses: { "201": { description: "Created" } } }
    },
    "/api/v1/installations/{installationId}": {
      get: { tags: ["Installations"], security: [{ ApiKeyAuth: [] }], parameters: [{ name: "installationId", in: "path", required: true, schema: { type: "integer" } }], responses: { "200": { description: "Installation" } } },
      put: { tags: ["Installations"], parameters: [{ name: "installationId", in: "path", required: true, schema: { type: "integer" } }], responses: { "200": { description: "Updated" } } },
      delete: { tags: ["Installations"], parameters: [{ name: "installationId", in: "path", required: true, schema: { type: "integer" } }], responses: { "204": { description: "Deleted" } } }
    },
    "/api/v1/installations/{installationId}/composite": {
      get: { tags: ["Installations"], security: [{ ApiKeyAuth: [] }], parameters: [{ name: "installationId", in: "path", required: true, schema: { type: "integer" } }], responses: { "200": { description: "Composite installation" } } }
    },
    "/api/v1/installations/{installationId}/last-reading": {
      get: { tags: ["Readings"], security: [{ ApiKeyAuth: [] }], parameters: [{ name: "installationId", in: "path", required: true, schema: { type: "integer" } }], responses: { "200": { description: "Most recent reading" } } }
    },
    "/api/v1/installations/{installationId}/readings": {
      get: {
        tags: ["Readings"], security: [{ ApiKeyAuth: [] }],
        parameters: [
          { name: "installationId", in: "path", required: true, schema: { type: "integer" } },
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 100 } },
          { name: "from", in: "query", schema: { type: "string", format: "date-time" } },
          { name: "to", in: "query", schema: { type: "string", format: "date-time" } },
          { name: "sort", in: "query", schema: { type: "string", enum: ["timestamp_asc", "timestamp_desc"] } }
        ],
        responses: { "200": { description: "Paginated readings" } }
      },
      post: { tags: ["Readings"], security: [{ DeviceKeyAuth: [] }], parameters: [{ name: "installationId", in: "path", required: true, schema: { type: "integer" } }], requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Reading" } } } }, responses: { "201": { description: "Reading created" } } }
    },
    "/api/v1/districts/{districtId}/summary": {
      get: { tags: ["Derived"], security: [{ ApiKeyAuth: [] }], parameters: [{ name: "districtId", in: "path", required: true, schema: { type: "integer" } }], responses: { "200": { description: "District generation summary" } } }
    }
  }
};

export default openapi;
