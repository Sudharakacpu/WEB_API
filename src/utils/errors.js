export class AppError extends Error {
  constructor(status, code, message, detail = {}) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export function errorHandler(error, req, res, _next) {
  if (error instanceof AppError) {
    return res.status(error.status).json({
      code: error.code,
      message: error.message,
      detail: error.detail,
      requestId: req.id
    });
  }

  if (error?.name === "ZodError") {
    return res.status(400).json({
      code: "VALIDATION_ERROR",
      message: "Request validation failed",
      detail: { issues: error.issues },
      requestId: req.id
    });
  }

  if (error?.code === "P2002") {
    return res.status(409).json({
      code: "RESOURCE_CONFLICT",
      message: "A resource with one of these unique values already exists",
      detail: { target: error.meta?.target ?? [] },
      requestId: req.id
    });
  }

  if (error?.code === "P2003" || error?.code === "P2014") {
    return res.status(409).json({
      code: "RESOURCE_IN_USE",
      message: "The resource is referenced by other records",
      detail: {},
      requestId: req.id
    });
  }

  if (error?.type === "entity.parse.failed" || error?.type === "entity.too.large") {
    return res.status(error.type === "entity.too.large" ? 413 : 400).json({
      code: error.type === "entity.too.large" ? "PAYLOAD_TOO_LARGE" : "INVALID_JSON",
      message: error.type === "entity.too.large" ? "Request body exceeds the allowed size" : "Request body is not valid JSON",
      detail: {},
      requestId: req.id
    });
  }

  req.log?.error({ err: error }, "Unhandled request error");
  return res.status(500).json({
    code: "INTERNAL_ERROR",
    message: "An unexpected server error occurred",
    detail: {},
    requestId: req.id
  });
}

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, "NOT_FOUND", "Route not found", { path: req.originalUrl }));
}
