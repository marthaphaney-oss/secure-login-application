// http.js — small helpers that make every route fail safely.

// An error we throw on purpose, with the HTTP status the client should see.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Express 4 does not catch errors thrown inside async handlers, so a single
// bad request can crash the whole process. Wrapping a handler with this sends
// any error (sync or async) to the error middleware below instead.
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve()
    .then(() => fn(req, res, next))
    .catch(next);

// 404 for any /api path no route matched.
export function notFound(req, res) {
  res.status(404).json({ error: "Not found" });
}

// Must be registered LAST and must take exactly 4 arguments —
// that is how Express knows it is an error handler.
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  // Errors we threw on purpose
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  // Malformed JSON body (thrown by express.json)
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON" });
  }
  // Body bigger than the limit
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request too large" });
  }
  // Database UNIQUE rule broken (e.g. duplicate username)
  if (err.code === "SQLITE_CONSTRAINT_UNIQUE") {
    return res.status(409).json({ error: "Already exists" });
  }

  // Anything else is a bug. Log the details for yourself,
  // but never leak them to the client.
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
}
