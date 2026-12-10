/**
 * Stalled-application alerts (Goal 10).
 *
 * An application is stalled when all of these hold:
 *   - its stage is active (APPLIED, SCREENING, INTERVIEW, OFFER)
 *   - its job opening is not archived
 *   - it entered that stage more than STALL_DAYS days ago
 *   - no dismissal exists for (application, current stage) made during this
 *     stay in the stage, i.e. dismissedAt >= stageEnteredAt
 *
 * Dismissals are keyed by (applicationId, dismissedStage), so advancing to a
 * new stage automatically re-arms the alert. The dismissedAt >= stageEnteredAt
 * check also covers re-entering the *same* stage (reject → reinstate): a
 * dismissal from the earlier stay doesn't silence the new one.
 */
const prisma = require('../lib/prisma');
const { badRequest, notFound } = require('../lib/http');
const { requireUuid } = require('../lib/validate');
const { ACTIVE_STAGES } = require('./pipelineService');

const STALL_DAYS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const stallCutoff = (now) => new Date(now.getTime() - STALL_DAYS * DAY_MS);

async function stalledApplicationIds(now) {
  const rows = await prisma.$queryRaw`
    SELECT a.id
    FROM "Application" a
    JOIN "JobOpening" j ON j.id = a."jobOpeningId"
    WHERE j."isArchived" = false
      AND a."currentStage" IN ('APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER')
      AND a."stageEnteredAt" < ${stallCutoff(now)}
      AND NOT EXISTS (
        SELECT 1 FROM "AlertDismissal" d
        WHERE d."applicationId" = a.id
          AND d."dismissedStage" = a."currentStage"
          AND d."dismissedAt" >= a."stageEnteredAt"
      )
    ORDER BY a."stageEnteredAt" ASC`;
  return rows.map((r) => r.id);
}

async function listAlerts(now = new Date()) {
  const ids = await stalledApplicationIds(now);
  const apps = await prisma.application.findMany({
    where: { id: { in: ids } },
    include: {
      jobOpening: { select: { id: true, title: true, department: true } },
      interviewers: { select: { interviewer: { select: { id: true, name: true } } } },
    },
  });
  const byId = new Map(apps.map((a) => [a.id, a]));

  const alerts = ids
    .map((id) => byId.get(id))
    .filter(Boolean) // row could vanish between the two queries
    .map((a) => ({
      applicationId: a.id,
      candidateName: a.candidateName,
      candidateEmail: a.candidateEmail,
      source: a.source,
      jobOpening: a.jobOpening,
      currentStage: a.currentStage,
      stageEnteredAt: a.stageEnteredAt,
      daysStalled: Math.floor((now - a.stageEnteredAt) / DAY_MS),
      interviewers: a.interviewers.map((i) => i.interviewer),
    }));

  return { count: alerts.length, thresholdDays: STALL_DAYS, alerts };
}

/**
 * Dismisses the alert for the application's *current* stage. Idempotent:
 * dismissing again just refreshes who/when.
 */
async function dismissAlert(applicationId, userId, now = new Date()) {
  requireUuid(applicationId, 'applicationId');
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { jobOpening: { select: { isArchived: true } } },
  });
  if (!app) throw notFound('Application not found');
  if (!ACTIVE_STAGES.includes(app.currentStage)) {
    throw badRequest(`Nothing to dismiss: ${app.currentStage} applications never raise stalled alerts.`);
  }
  if (app.jobOpening.isArchived) {
    throw badRequest('Nothing to dismiss: applications in archived openings never raise stalled alerts.');
  }
  if (app.stageEnteredAt >= stallCutoff(now)) {
    throw badRequest(`Nothing to dismiss: this application has not been in ${app.currentStage} for more than ${STALL_DAYS} days.`);
  }

  const dismissal = await prisma.alertDismissal.upsert({
    where: { applicationId_dismissedStage: { applicationId, dismissedStage: app.currentStage } },
    create: { applicationId, dismissedStage: app.currentStage, dismissedById: userId, dismissedAt: now },
    update: { dismissedById: userId, dismissedAt: now },
  });
  return dismissal;
}

module.exports = { listAlerts, dismissAlert, STALL_DAYS };
