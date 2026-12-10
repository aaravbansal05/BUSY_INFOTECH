/**
 * Bulk advance / reject (Goal 7).
 *
 * Each application is moved in its own transaction through the same
 * pipelineService rules as the single-application endpoints, so one ineligible
 * candidate never blocks the rest. The caller gets a per-candidate report.
 */
const prisma = require('../lib/prisma');
const { HttpError, badRequest } = require('../lib/http');
const { isUuid } = require('../lib/validate');
const { applyTransition } = require('./pipelineService');

const BULK_ACTIONS = ['ADVANCE', 'REJECT'];
const MAX_BULK = 200;

function validateBulkRequest(body) {
  const { applicationIds, action, comment } = body || {};
  if (!BULK_ACTIONS.includes(action)) throw badRequest(`action must be one of: ${BULK_ACTIONS.join(', ')}`);
  if (!Array.isArray(applicationIds) || applicationIds.length === 0) {
    throw badRequest('applicationIds must be a non-empty array');
  }
  if (applicationIds.length > MAX_BULK) throw badRequest(`At most ${MAX_BULK} applications per bulk action`);
  if (comment !== undefined && comment !== null && typeof comment !== 'string') {
    throw badRequest('comment must be a string');
  }
  return {
    ids: [...new Set(applicationIds)], // the same candidate selected twice is moved once
    action,
    comment: typeof comment === 'string' && comment.trim() ? comment.trim() : undefined,
  };
}

async function runBulk(body, actorId) {
  const { ids, action, comment } = validateBulkRequest(body);

  const validIds = ids.filter(isUuid);
  const known = await prisma.application.findMany({
    where: { id: { in: validIds } },
    select: { id: true, candidateName: true, currentStage: true },
  });
  const byId = new Map(known.map((a) => [a.id, a]));

  const succeeded = [];
  const failed = [];

  // Sequential on purpose: predictable ordering in the report and no burst of
  // parallel transactions against a small connection pool.
  for (const id of ids) {
    const app = byId.get(id);
    if (!isUuid(id) || !app) {
      failed.push({
        id,
        candidateName: null,
        currentStage: null,
        reason: isUuid(id) ? 'Application not found' : 'Not a valid application ID',
      });
      continue;
    }
    try {
      const result = await applyTransition(id, action, actorId, { comment: action === 'REJECT' ? comment : undefined });
      succeeded.push({ id, candidateName: app.candidateName, fromStage: result.fromStage, toStage: result.toStage });
    } catch (err) {
      if (!(err instanceof HttpError)) throw err; // a real failure, not a rule refusal
      failed.push({ id, candidateName: app.candidateName, currentStage: app.currentStage, reason: err.message });
    }
  }

  return { action, succeeded, failed };
}

module.exports = { runBulk, BULK_ACTIONS };
