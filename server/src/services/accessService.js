/**
 * Who may see which application. Every route that reads or acts on a single
 * application goes through here, so the interviewer rule lives in one place.
 */
const prisma = require('../lib/prisma');
const { forbidden, notFound } = require('../lib/http');
const { requireUuid } = require('../lib/validate');

const applicationInclude = {
  jobOpening: { select: { id: true, title: true, department: true, isArchived: true } },
  interviewers: {
    select: { assignedAt: true, interviewer: { select: { id: true, name: true, email: true } } },
    orderBy: { assignedAt: 'asc' },
  },
};

// Flatten the join table so clients get interviewers: [{ id, name, email, assignedAt }].
function shapeApplication(application) {
  return {
    ...application,
    interviewers: application.interviewers.map(({ assignedAt, interviewer }) => ({ ...interviewer, assignedAt })),
  };
}

/** Prisma where-fragment: interviewers only ever see applications whose panel they are on (Goal 1). */
function visibilityFilter(user) {
  return user.role === 'INTERVIEWER' ? { interviewers: { some: { interviewerId: user.id } } } : {};
}

/**
 * Loads an application and enforces visibility: 400 for a malformed id, 404 if
 * it doesn't exist, 403 if it exists but this interviewer isn't on its panel.
 */
async function findVisibleApplication(id, user, include = applicationInclude) {
  requireUuid(id);
  const application = await prisma.application.findUnique({ where: { id }, include });
  if (!application) throw notFound('Application not found');
  if (user.role === 'INTERVIEWER') {
    const assigned = await prisma.applicationInterviewer.findUnique({
      where: { applicationId_interviewerId: { applicationId: id, interviewerId: user.id } },
    });
    if (!assigned) throw forbidden('You are not assigned to this application');
  }
  return application;
}

async function loadApplication(id) {
  return shapeApplication(await prisma.application.findUnique({ where: { id }, include: applicationInclude }));
}

module.exports = { applicationInclude, shapeApplication, visibilityFilter, findVisibleApplication, loadApplication };
