/**
 * Dashboard aggregations (Goal 8). Every number is computed in the database.
 *
 * Scope: applications in non-archived openings. Recruiters see everything;
 * interviewers see the same numbers computed over only their assigned
 * applications. All calendar boundaries are in UTC.
 *
 * Metric definitions (there is no interview-scheduling model, so
 * "interviews this week" uses entry into the INTERVIEW stage as its proxy):
 *   openPositions      openings with status OPEN that are not archived
 *                      (interviewer: only openings they have an assigned candidate in)
 *   activeApplications currentStage in APPLIED, SCREENING, INTERVIEW, OFFER
 *   interviewsThisWeek currentStage = INTERVIEW and stageEnteredAt in the last 7 days (rolling)
 *   hiresThisMonth     currentStage = HIRED and stageEnteredAt since the 1st of this month (UTC)
 *   weeklyTrend        applications created per ISO week (Monday 00:00 UTC), last 12 weeks
 *                      including the current one, zero-filled
 */
const { Prisma } = require('@prisma/client');
const prisma = require('../lib/prisma');
const { STAGES } = require('../lib/validate');
const { ACTIVE_STAGES } = require('./pipelineService');
const { visibilityFilter } = require('./accessService');

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKS = 12;

/** Monday 00:00 UTC of the week containing `date`. */
function startOfWeekUtc(date) {
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - daysSinceMonday));
}

const startOfMonthUtc = (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));

async function weeklyTrend(user, now) {
  const firstWeek = new Date(startOfWeekUtc(now).getTime() - (WEEKS - 1) * 7 * DAY_MS);
  const scope =
    user.role === 'INTERVIEWER'
      ? Prisma.sql`AND EXISTS (SELECT 1 FROM "ApplicationInterviewer" ai
                               WHERE ai."applicationId" = a.id AND ai."interviewerId" = ${user.id}::uuid)`
      : Prisma.empty;

  // Postgres weeks start on Monday, matching startOfWeekUtc.
  const rows = await prisma.$queryRaw`
    SELECT date_trunc('week', a."createdAt") AS week, COUNT(*)::int AS count
    FROM "Application" a
    JOIN "JobOpening" j ON j.id = a."jobOpeningId"
    WHERE j."isArchived" = false AND a."createdAt" >= ${firstWeek}
    ${scope}
    GROUP BY 1`;

  const countByWeek = new Map(rows.map((r) => [new Date(r.week).toISOString().slice(0, 10), r.count]));
  return Array.from({ length: WEEKS }, (_, i) => {
    const weekStart = new Date(firstWeek.getTime() + i * 7 * DAY_MS).toISOString().slice(0, 10);
    return { weekStart, count: countByWeek.get(weekStart) || 0 };
  });
}

async function getDashboard(user, now = new Date()) {
  const scope = { jobOpening: { isArchived: false }, ...visibilityFilter(user) };

  const openPositionsWhere = { status: 'OPEN', isArchived: false };
  if (user.role === 'INTERVIEWER') {
    openPositionsWhere.applications = { some: { interviewers: { some: { interviewerId: user.id } } } };
  }

  const [openPositions, grouped, interviewsThisWeek, hiresThisMonth, trend] = await Promise.all([
    prisma.jobOpening.count({ where: openPositionsWhere }),
    prisma.application.groupBy({ by: ['jobOpeningId', 'currentStage'], where: scope, _count: { _all: true } }),
    prisma.application.count({
      where: { ...scope, currentStage: 'INTERVIEW', stageEnteredAt: { gte: new Date(now.getTime() - 7 * DAY_MS) } },
    }),
    prisma.application.count({
      where: { ...scope, currentStage: 'HIRED', stageEnteredAt: { gte: startOfMonthUtc(now) } },
    }),
    weeklyTrend(user, now),
  ]);

  // One grouped query feeds both breakdowns.
  const byStage = Object.fromEntries(STAGES.map((s) => [s, 0]));
  const perOpening = new Map();
  for (const row of grouped) {
    const n = row._count._all;
    byStage[row.currentStage] += n;
    const o = perOpening.get(row.jobOpeningId) || { count: 0, active: 0 };
    o.count += n;
    if (ACTIVE_STAGES.includes(row.currentStage)) o.active += n;
    perOpening.set(row.jobOpeningId, o);
  }

  // Recruiters see every non-archived opening (zero rows included);
  // interviewers only openings they have a candidate in.
  const openings = await prisma.jobOpening.findMany({
    where: user.role === 'INTERVIEWER' ? { id: { in: [...perOpening.keys()] } } : { isArchived: false },
    select: { id: true, title: true, department: true, status: true },
    orderBy: { title: 'asc' },
  });
  const byOpening = openings.map((o) => ({
    jobOpeningId: o.id,
    title: o.title,
    department: o.department,
    status: o.status,
    count: perOpening.get(o.id)?.count || 0,
    activeCount: perOpening.get(o.id)?.active || 0,
  }));

  const activeApplications = ACTIVE_STAGES.reduce((sum, s) => sum + byStage[s], 0);

  return {
    scope: user.role === 'INTERVIEWER' ? 'ASSIGNED' : 'ALL',
    generatedAt: now.toISOString(),
    metrics: { openPositions, activeApplications, interviewsThisWeek, hiresThisMonth },
    byOpening,
    byStage,
    weeklyTrend: trend,
  };
}

module.exports = { getDashboard, startOfWeekUtc, startOfMonthUtc };
