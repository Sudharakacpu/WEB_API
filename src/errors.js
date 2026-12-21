export function errorBody(code, message, detail = {}) {
  return { code, message, detail };
}

export function sendError(res, status, code, message, detail) {
  return res.status(status).json(errorBody(code, message, detail));
}
