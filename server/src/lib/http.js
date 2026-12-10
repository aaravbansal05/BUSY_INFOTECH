/**
 * Small HTTP helpers shared by every route.
 */

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const badRequest = (message, details) => new HttpError(400, message, details);
const unauthorized = (message = 'Authentication required') => new HttpError(401, message);
const forbidden = (message = 'You do not have permission to do this') => new HttpError(403, message);
const notFound = (message = 'Not found') => new HttpError(404, message);

// Express 4 does not forward rejected promises to the error handler; this does.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { HttpError, badRequest, unauthorized, forbidden, notFound, asyncHandler };
