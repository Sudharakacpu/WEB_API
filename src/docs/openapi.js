const idParameter = (name, description) => ({
  name,
  in: "path",
  required: true,
  description,
  schema: { type: "integer", minimum: 1 }
});

const bearer = [{ BearerAuth: [] }];
const apiKey = [{ DeviceToken: [] }];
const resourceResponse = (description) => ({
  "200": { description },
  "304": { description: "Not modified; the response body is empty" },
  "401": { description: "Authentication failed" },
  "403": { description: "The principal is not permitted to access this resource" },
  "404": { description: "Resource not found" }
});

const openapi = {
  openapi: "3.0.3",
  info: {
    title: "SLSEA Real-Time Solar Generation API",
    version: "1.0.0",
    description: "Jurisdiction-scoped REST API for solar installation metadata and append-only generation readings."
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "Authentication" },
    { name: "Geography" },
    { name: "Installations" },
    { name: "Readings" },
    { name: "Operations" },
    { name: "Health" }
  ],
  components: {
    securitySchemes: {
      BearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      DeviceToken: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Short-lived token obtained with device credentials" }
    },
    parameters: {
      IfMatch: { name: "If-Match", in: "header", required: true, schema: { type: "string" }, description: "ETag from the current representation" },
      IfNoneMatch: { name: "If-None-Match", in: "header", schema: { type: "string" }, description: "Return 304 when the representation has not changed" }
    },
    schemas: {
      Error: {
        type: "object",
        required: ["code", "message", "detail"],
        properties: {
          code: { type: "string" },
          message: { type: "string" },
          detail: { type: "object", additionalProperties: true },
          requestId: { type: "string" }
        }
      },
      TokenRequest: {
        type: "object",
        required: ["username", "password"],
        properties: { username: { type: "string" }, password: { type: "string", format: "password" } },
        additionalProperties: false
      },
      DeviceTokenRequest: {
        type: "object",
        required: ["meterId", "deviceSecret"],
        properties: { meterId: { type: "string" }, deviceSecret: { type: "string", format: "password" } },
        additionalProperties: false
      },
      TokenResponse: {
        type: "object",
        required: ["accessToken", "tokenType", "expiresIn"],
        properties: { accessToken: { type: "string" }, tokenType: { type: "string", example: "Bearer" }, expiresIn: { type: "string" } }
      },
      Province: {
        type: "object",
        required: ["name", "code"],
        properties: { id: { type: "integer" }, name: { type: "string" }, code: { type: "string" }, revision: { type: "integer" }, createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" } },
        additionalProperties: false
      },
      District: {
        type: "object",
        required: ["provinceId", "name", "code"],
        properties: { id: { type: "integer" }, provinceId: { type: "integer" }, name: { type: "string" }, code: { type: "string" }, revision: { type: "integer" }, createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" } },
        additionalProperties: false
      },
      Substation: {
        type: "object",
        required: ["districtId", "name", "code", "capacityKw"],
        properties: { id: { type: "integer" }, districtId: { type: "integer" }, name: { type: "string" }, code: { type: "string" }, capacityKw: { type: "number" }, revision: { type: "integer" }, createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" } },
        additionalProperties: false
      },
      Installation: {
        type: "object",
        properties: { id: { type: "integer" }, substationId: { type: "integer" }, name: { type: "string" }, meterId: { type: "string" }, capacityKw: { type: "number" }, active: { type: "boolean" }, revision: { type: "integer" }, createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" } }
      },
      ReadingInput: {
        type: "object",
        required: ["timestamp", "powerKw", "energyKwh", "voltageV"],
        properties: {
          timestamp: { type: "string", format: "date-time" },
          powerKw: { type: "number", minimum: 0 },
          energyKwh: { type: "number", minimum: 0 },
          voltageV: { type: "number", minimum: 0 }
        },
        additionalProperties: false
      },
      Reading: {
        allOf: [
          { $ref: "#/components/schemas/ReadingInput" },
          { type: "object", properties: { id: { type: "string" }, installationId: { type: "integer" }, createdAt: { type: "string", format: "date-time" } } }
        ]
      },
      Page: {
        type: "object",
        properties: {
          page: { type: "integer" },
          limit: { type: "integer" },
          total: { type: "integer" },
          next: { type: "string", nullable: true },
          previous: { type: "string", nullable: true }
        }
      }
    },
    responses: {
      Error: {
        description: "Consistent error representation",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
      }
    }
  },
  paths: {
    "/healthz": { get: { tags: ["Health"], summary: "Liveness check", responses: { "200": { description: "Process is alive" } } } },
    "/readyz": { get: { tags: ["Health"], summary: "Database readiness check", responses: { "200": { description: "Ready" }, "503": { description: "Database unavailable" } } } },
    "/api/v1/auth/user-tokens": {
      post: {
        tags: ["Authentication"],
        summary: "Exchange an SLSEA user credential for a short-lived access token",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/TokenRequest" } } } },
        responses: { "200": { description: "User access token", content: { "application/json": { schema: { $ref: "#/components/schemas/TokenResponse" } } } }, "401": { $ref: "#/components/responses/Error" } }
      }
    },
    "/api/v1/auth/device-tokens": {
      post: {
        tags: ["Authentication"],
        summary: "Exchange an installation's meter credentials for a device token",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/DeviceTokenRequest" } } } },
        responses: { "200": { description: "Device access token", content: { "application/json": { schema: { $ref: "#/components/schemas/TokenResponse" } } } }, "401": { $ref: "#/components/responses/Error" } }
      }
    },
    "/api/v1/provinces": {
      get: { tags: ["Geography"], security: bearer, summary: "List readable provinces", responses: resourceResponse("Scoped province collection") },
      post: { tags: ["Geography"], security: bearer, summary: "Create a province (metadata administrator)", requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/Province" } } } }, responses: { "201": { description: "Created; Location identifies the resource" }, "400": { $ref: "#/components/responses/Error" } } }
    },
    "/api/v1/provinces/{provinceId}": {
      get: { tags: ["Geography"], security: bearer, parameters: [idParameter("provinceId", "Province identifier"), { $ref: "#/components/parameters/IfNoneMatch" }], responses: resourceResponse("Province") },
      put: { tags: ["Geography"], security: bearer, parameters: [idParameter("provinceId", "Province identifier"), { $ref: "#/components/parameters/IfMatch" }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/Province" } } } }, responses: { "200": { description: "Updated" }, "412": { $ref: "#/components/responses/Error" }, "428": { $ref: "#/components/responses/Error" } } },
      delete: { tags: ["Geography"], security: bearer, parameters: [idParameter("provinceId", "Province identifier"), { $ref: "#/components/parameters/IfMatch" }], responses: { "204": { description: "Deleted" }, "409": { $ref: "#/components/responses/Error" } } }
    },
    "/api/v1/districts": {
      get: { tags: ["Geography"], security: bearer, summary: "List readable districts", responses: resourceResponse("Scoped district collection") },
      post: { tags: ["Geography"], security: bearer, summary: "Create a district", requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/District" } } } }, responses: { "201": { description: "Created" } } }
    },
    "/api/v1/provinces/{provinceId}/districts": {
      get: { tags: ["Geography"], security: bearer, parameters: [idParameter("provinceId", "Province identifier")], responses: resourceResponse("Scoped districts") },
      post: { tags: ["Geography"], security: bearer, summary: "Create a district under this province", parameters: [idParameter("provinceId", "Province identifier")], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/District" } } } }, responses: { "201": { description: "Created; Location identifies the district" }, "400": { $ref: "#/components/responses/Error" } } }
    },
    "/api/v1/districts/{districtId}": {
      get: { tags: ["Geography"], security: bearer, parameters: [idParameter("districtId", "District identifier")], responses: resourceResponse("District") },
      put: { tags: ["Geography"], security: bearer, parameters: [idParameter("districtId", "District identifier"), { $ref: "#/components/parameters/IfMatch" }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/District" } } } }, responses: { "200": { description: "Updated" }, "412": { $ref: "#/components/responses/Error" } } },
      delete: { tags: ["Geography"], security: bearer, parameters: [idParameter("districtId", "District identifier"), { $ref: "#/components/parameters/IfMatch" }], responses: { "204": { description: "Deleted" }, "409": { $ref: "#/components/responses/Error" } } }
    },
    "/api/v1/districts/{districtId}/substations": {
      get: { tags: ["Geography"], security: bearer, parameters: [idParameter("districtId", "District identifier")], responses: resourceResponse("Scoped substations") },
      post: { tags: ["Geography"], security: bearer, summary: "Create a substation under this district", parameters: [idParameter("districtId", "District identifier")], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/Substation" } } } }, responses: { "201": { description: "Created; Location identifies the substation" }, "400": { $ref: "#/components/responses/Error" } } }
    },
    "/api/v1/substations": {
      get: { tags: ["Geography"], security: bearer, summary: "List readable substations", responses: resourceResponse("Scoped substation collection") },
      post: { tags: ["Geography"], security: bearer, summary: "Create a substation", requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/Substation" } } } }, responses: { "201": { description: "Created" } } }
    },
    "/api/v1/substations/{substationId}": {
      get: { tags: ["Geography"], security: bearer, parameters: [idParameter("substationId", "Substation identifier")], responses: resourceResponse("Substation") },
      put: { tags: ["Geography"], security: bearer, parameters: [idParameter("substationId", "Substation identifier"), { $ref: "#/components/parameters/IfMatch" }], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/Substation" } } } }, responses: { "200": { description: "Updated" }, "412": { $ref: "#/components/responses/Error" } } },
      delete: { tags: ["Geography"], security: bearer, parameters: [idParameter("substationId", "Substation identifier"), { $ref: "#/components/parameters/IfMatch" }], responses: { "204": { description: "Deleted" }, "409": { $ref: "#/components/responses/Error" } } }
    },
    "/api/v1/substations/{substationId}/installations": {
      get: { tags: ["Installations"], security: bearer, parameters: [idParameter("substationId", "Substation identifier")], responses: resourceResponse("Scoped installations") },
      post: { tags: ["Installations"], security: bearer, summary: "Create an installation under this substation", parameters: [idParameter("substationId", "Substation identifier")], requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["substationId", "name", "meterId", "deviceSecret", "capacityKw"], properties: { substationId: { type: "integer" }, name: { type: "string" }, meterId: { type: "string" }, deviceSecret: { type: "string", format: "password" }, capacityKw: { type: "number" } }, additionalProperties: false } } } }, responses: { "201": { description: "Created; Location identifies the installation" }, "400": { $ref: "#/components/responses/Error" } } }
    },
    "/api/v1/installations": {
      get: { tags: ["Installations"], security: bearer, responses: resourceResponse("Scoped installations") },
      post: { tags: ["Installations"], security: bearer, summary: "Create an installation (secret is returned only to this request)", requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["substationId", "name", "meterId", "deviceSecret", "capacityKw"], properties: { substationId: { type: "integer" }, name: { type: "string" }, meterId: { type: "string" }, deviceSecret: { type: "string", format: "password" }, capacityKw: { type: "number" } }, additionalProperties: false } } } }, responses: { "201": { description: "Created" } } }
    },
    "/api/v1/installations/{installationId}": {
      get: { tags: ["Installations"], security: bearer, parameters: [idParameter("installationId", "Installation identifier")], responses: resourceResponse("Installation") },
      patch: { tags: ["Installations"], security: bearer, parameters: [idParameter("installationId", "Installation identifier"), { $ref: "#/components/parameters/IfMatch" }], requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { name: { type: "string" }, capacityKw: { type: "number" }, active: { type: "boolean" } }, additionalProperties: false } } } }, responses: { "200": { description: "Updated" }, "412": { $ref: "#/components/responses/Error" } } },
      delete: { tags: ["Installations"], security: bearer, parameters: [idParameter("installationId", "Installation identifier")], responses: { "409": { description: "Deactivate the installation to preserve reading history" } } }
    },
    "/api/v1/installations/{installationId}/composite": {
      get: { tags: ["Installations"], security: bearer, parameters: [idParameter("installationId", "Installation identifier")], responses: resourceResponse("Installation and associated hierarchy/latest reading") }
    },
    "/api/v1/installations/{installationId}/last-reading": {
      get: { tags: ["Readings"], security: bearer, parameters: [idParameter("installationId", "Installation identifier")], responses: resourceResponse("Latest known reading") }
    },
    "/api/v1/readings": {
      get: {
        tags: ["Readings"], security: bearer, summary: "Query readings with geographic and time filters",
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 500, default: 100 } },
          { name: "from", in: "query", schema: { type: "string", format: "date-time" } },
          { name: "to", in: "query", schema: { type: "string", format: "date-time" } },
          { name: "sort", in: "query", schema: { type: "string", enum: ["timestamp_asc", "timestamp_desc"] } },
          ...["provinceId", "districtId", "substationId", "installationId"].map((name) => ({ name, in: "query", schema: { type: "integer", minimum: 1 } })),
          { $ref: "#/components/parameters/IfNoneMatch" }
        ],
        responses: resourceResponse("Paginated, filtered readings with total and next/previous links")
      }
    },
    "/api/v1/installations/{installationId}/readings": {
      get: {
        tags: ["Readings"], security: bearer,
        parameters: [idParameter("installationId", "Installation identifier"), { name: "page", in: "query", schema: { type: "integer", default: 1 } }, { name: "limit", in: "query", schema: { type: "integer", default: 100 } }, { name: "from", in: "query", schema: { type: "string", format: "date-time" } }, { name: "to", in: "query", schema: { type: "string", format: "date-time" } }, { name: "sort", in: "query", schema: { type: "string", enum: ["timestamp_asc", "timestamp_desc"] } }],
        responses: resourceResponse("Installation reading history")
      },
      post: {
        tags: ["Readings"], security: apiKey, summary: "Ingest a reading for the installation encoded in the device token",
        parameters: [idParameter("installationId", "Installation identifier")],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ReadingInput" } } } },
        responses: { "201": { description: "Created; Location identifies the reading" }, "200": { description: "Exact retry returned the existing reading" }, "409": { $ref: "#/components/responses/Error" } }
      }
    },
    "/api/v1/installations/{installationId}/readings/{readingId}": {
      get: { tags: ["Readings"], security: bearer, parameters: [idParameter("installationId", "Installation identifier"), { ...idParameter("readingId", "Reading identifier"), schema: { type: "string", pattern: "^[0-9]+$" } }], responses: resourceResponse("Reading") }
    },
    "/api/v1/districts/{districtId}/summary": {
      get: { tags: ["Operations"], security: bearer, parameters: [idParameter("districtId", "District identifier")], responses: resourceResponse("District aggregate and data freshness") }
    }
  }
};

export default openapi;
