const { isProduction } = require("../config/env");

function notFound(req, res, next) {
  res.status(404);

  next(new Error(`Route not found: ${req.originalUrl}`));
}

// Postgres error codes worth translating into something a person can act on.
const PG_ERRORS = {
  "23P01": [409, "That time overlaps another appointment for this therapist."],
  "23505": [409, "That record already exists."],
  "23503": [400, "That refers to something that does not exist."],
  "23514": [400, "One of the values is not allowed."],
  "22P02": [400, "One of the values has the wrong format."],
  "22007": [400, "That date or time is not valid."],
  "22008": [400, "That date or time is out of range."],
};

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Malformed JSON bodies and oversized payloads from express.json().
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "The request body is not valid JSON." });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "The request is too large." });
  }

  if (err.code && PG_ERRORS[err.code]) {
    const [status, message] = PG_ERRORS[err.code];
    return res.status(status).json({ error: message });
  }

  const statusCode =
    err.status || err.statusCode || (res.statusCode >= 400 ? res.statusCode : 500);

  if (statusCode >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, err);
  }

  // Internal details (SQL, stack traces, file paths) stay in the server log.
  const message =
    statusCode >= 500 && isProduction
      ? "Something went wrong on our side. Please try again."
      : err.message || "Server error";

  res.status(statusCode).json({ error: message });
}

module.exports = {
  notFound,
  errorHandler,
};
