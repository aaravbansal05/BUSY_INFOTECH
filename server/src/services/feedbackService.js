/**
 * Interviewer feedback (Goal 9).
 *
 * Feedback is a FEEDBACK timeline event, nothing more. The timeline is
 * append-only: no code path in this server updates or deletes a TimelineEvent.
 */
const prisma = require('../lib/prisma');
const { badRequest } = require('../lib/http');

const MAX_COMMENT = 5000;

function formatFeedback(body) {
  const { comment, rating } = body || {};
  if (typeof comment !== 'string' || !comment.trim()) throw badRequest('comment is required');
  if (comment.length > MAX_COMMENT) throw badRequest(`comment must be at most ${MAX_COMMENT} characters`);

  if (rating === undefined || rating === null) return comment.trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw badRequest('rating must be a whole number from 1 to 5');
  }
  return `Rating: ${rating}/5\n${comment.trim()}`;
}

async function addFeedback(applicationId, actorId, body) {
  const comment = formatFeedback(body);
  return prisma.timelineEvent.create({
    data: { applicationId, actorId, eventType: 'FEEDBACK', comment },
    include: { actor: { select: { id: true, name: true, role: true } } },
  });
}

module.exports = { addFeedback, formatFeedback };
