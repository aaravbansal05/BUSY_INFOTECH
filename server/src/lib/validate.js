/**
 * Input validation helpers. Each throws a 400 HttpError with a readable message,
 * so route handlers can stay linear.
 */
const { badRequest } = require('./http');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const STAGES = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED'];
const JOB_STATUSES = ['OPEN', 'CLOSED'];

const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

function requireUuid(value, field = 'id') {
  if (!isUuid(value)) throw badRequest(`${field} must be a valid UUID`);
  return value;
}

/**
 * Reads a string field from a body.
 *  - required: must be present and non-empty
 *  - optional (partial update): undefined means "not provided"; empty is rejected
 *  - nullable: null / "" clears the value
 */
function readString(body, field, { required = false, nullable = false, max = 5000 } = {}) {
  const raw = body[field];
  if (raw === undefined) {
    if (required) throw badRequest(`${field} is required`);
    return undefined;
  }
  if (raw === null || (nullable && typeof raw === 'string' && raw.trim() === '')) {
    if (nullable) return null;
    throw badRequest(`${field} cannot be empty`);
  }
  if (typeof raw !== 'string') throw badRequest(`${field} must be a string`);
  const value = raw.trim();
  if (!value) throw badRequest(`${field} cannot be empty`);
  if (value.length > max) throw badRequest(`${field} must be at most ${max} characters`);
  return value;
}

function readEmail(body, field, opts) {
  const value = readString(body, field, { ...opts, max: 254 });
  if (value === undefined || value === null) return value;
  if (!EMAIL_RE.test(value)) throw badRequest(`${field} must be a valid email address`);
  return value.toLowerCase();
}

function readEnum(value, allowed, field) {
  if (value === undefined) return undefined;
  if (!allowed.includes(value)) throw badRequest(`${field} must be one of: ${allowed.join(', ')}`);
  return value;
}

function readPositiveInt(value, field, { defaultValue, max }) {
  if (value === undefined || value === '') return defaultValue;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw badRequest(`${field} must be a positive integer`);
  return max ? Math.min(n, max) : n;
}

/** Drops undefined keys, so a partial update only touches provided fields. */
const compact = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

module.exports = {
  STAGES,
  JOB_STATUSES,
  isUuid,
  requireUuid,
  readString,
  readEmail,
  readEnum,
  readPositiveInt,
  compact,
};
