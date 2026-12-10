/**
 * Pipeline state machine (Goals 4 & 9).
 *
 *   APPLIED → SCREENING → INTERVIEW → OFFER → HIRED     (one step at a time)
 *   any active stage → REJECTED                         (remembers previousStage)
 *   REJECTED → previousStage                            (reinstate, exact stage)
 *
 * The rules are pure functions (plan*) that either describe a move or throw a
 * 400 explaining why it's illegal. applyTransition() runs a planned move and
 * its timeline event in one transaction, guarded against concurrent moves.
 * Single-application routes and bulk actions both go through here, so they
 * can never disagree about what is allowed.
 */
const prisma = require('../lib/prisma');
const { HttpError, badRequest, notFound } = require('../lib/http');
const { STAGES } = require('../lib/validate');

const PIPELINE = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED'];
const ACTIVE_STAGES = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER'];
const ACTIONS = ['ADVANCE', 'REJECT', 'REINSTATE'];

const nextStage = (stage) => {
  const i = PIPELINE.indexOf(stage);
  return i >= 0 && i < PIPELINE.length - 1 ? PIPELINE[i + 1] : null;
};

/**
 * @param app       { currentStage, previousStage }
 * @param toStage   optional: the stage the caller expects to move to. If given
 *                  it must be the next stage; this is where skips are refused.
 */
function planAdvance(app, toStage) {
  const from = app.currentStage;
  if (from === 'HIRED') {
    throw badRequest('Cannot advance: the candidate is already HIRED, the final stage of the pipeline.');
  }
  if (from === 'REJECTED') {
    throw badRequest('Cannot advance: the application is REJECTED. Reinstate it first to resume the pipeline.');
  }
  const to = nextStage(from);

  if (toStage !== undefined && toStage !== to) {
    if (!STAGES.includes(toStage)) {
      throw badRequest(`toStage must be one of: ${STAGES.join(', ')}`);
    }
    if (toStage === 'REJECTED') {
      throw badRequest('Use the reject action to move an application to REJECTED.');
    }
    if (PIPELINE.indexOf(toStage) <= PIPELINE.indexOf(from)) {
      throw badRequest(
        `Cannot move from ${from} back to ${toStage}: the pipeline only moves forward. ` +
          'To undo a rejection, use reinstate.'
      );
    }
    throw badRequest(
      `Cannot skip from ${from} to ${toStage}: applications advance one stage at a time, ` +
        `so the only legal next stage is ${to}.`
    );
  }

  return { eventType: 'STAGE_CHANGED', fromStage: from, toStage: to, data: { currentStage: to } };
}

function planReject(app) {
  const from = app.currentStage;
  if (from === 'REJECTED') throw badRequest('Cannot reject: the application is already REJECTED.');
  if (from === 'HIRED') throw badRequest('Cannot reject: the candidate has already been HIRED.');
  return {
    eventType: 'REJECTED',
    fromStage: from,
    toStage: 'REJECTED',
    data: { currentStage: 'REJECTED', previousStage: from },
  };
}

function planReinstate(app) {
  if (app.currentStage !== 'REJECTED') {
    throw badRequest(`Cannot reinstate: only REJECTED applications can be reinstated (this one is ${app.currentStage}).`);
  }
  if (!app.previousStage) {
    throw badRequest('Cannot reinstate: the stage this application was rejected from is unknown.');
  }
  return {
    eventType: 'REINSTATED',
    fromStage: 'REJECTED',
    toStage: app.previousStage,
    data: { currentStage: app.previousStage, previousStage: null },
  };
}

function plan(action, app, { toStage } = {}) {
  if (action === 'ADVANCE') return planAdvance(app, toStage);
  if (action === 'REJECT') return planReject(app);
  if (action === 'REINSTATE') return planReinstate(app);
  throw badRequest(`action must be one of: ${ACTIONS.join(', ')}`);
}

/**
 * Applies one transition atomically: the stage update and its timeline event
 * commit together or not at all.
 *
 * Concurrency: the update is conditional on the stage we read (compare-and-set),
 * so if two recruiters move the same candidate at once, exactly one wins and
 * the other gets 409 instead of a double move or a duplicate timeline entry.
 *
 * @returns { application, fromStage, toStage }
 */
async function applyTransition(applicationId, action, actorId, { comment, toStage } = {}) {
  return prisma.$transaction(async (tx) => {
    const app = await tx.application.findUnique({
      where: { id: applicationId },
      select: { id: true, candidateName: true, currentStage: true, previousStage: true },
    });
    if (!app) throw notFound('Application not found');

    const move = plan(action, app, { toStage });
    const now = new Date();

    const { count } = await tx.application.updateMany({
      where: { id: app.id, currentStage: app.currentStage },
      data: { ...move.data, stageEnteredAt: now },
    });
    if (count === 0) {
      throw new HttpError(409, 'This application was changed by someone else just now. Refresh and try again.');
    }

    await tx.timelineEvent.create({
      data: {
        applicationId: app.id,
        actorId,
        eventType: move.eventType,
        fromStage: move.fromStage,
        toStage: move.toStage,
        comment: comment || null,
        createdAt: now,
      },
    });

    return { application: app, fromStage: move.fromStage, toStage: move.toStage };
  });
}

module.exports = {
  PIPELINE,
  ACTIVE_STAGES,
  ACTIONS,
  nextStage,
  planAdvance,
  planReject,
  planReinstate,
  applyTransition,
};
