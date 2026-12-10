const express = require('express');
const prisma = require('../lib/prisma');
const { asyncHandler, badRequest, forbidden, notFound } = require('../lib/http');
const {
  STAGES,
  isUuid,
  requireUuid,
  readString,
  readEmail,
  readEnum,
  readPositiveInt,
  compact,
} = require('../lib/validate');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const recruiterOnly = requireRole('RECRUITER');

const SORT_FIELDS = ['createdAt', 'currentStage', 'updatedAt'];
const MAX_PAGE_SIZE = 100;

// Fields that only the pipeline endpoints (stage moves) may change.
const PIPELINE_FIELDS = ['currentStage', 'previousStage', 'stageEnteredAt'];

const listInclude = {
  jobOpening: { select: { id: true, title: true, department: true, isArchived: true } },
  interviewers: {
    select: { assignedAt: true, interviewer: { select: { id: true, name: true, email: true } } },
    orderBy: { assignedAt: 'asc' },
  },
};

// Flatten the join table so clients get interviewers: [{ id, name, email, assignedAt }].
function shape(application) {
  return {
    ...application,
    interviewers: application.interviewers.map(({ assignedAt, interviewer }) => ({ ...interviewer, assignedAt })),
  };
}

/** Interviewers only ever see applications whose panel they are on (Goal 1). */
function visibilityFilter(user) {
  return user.role === 'INTERVIEWER' ? { interviewers: { some: { interviewerId: user.id } } } : {};
}

/**
 * Loads an application and enforces visibility: 404 if it doesn't exist,
 * 403 if it exists but this interviewer isn't on its panel.
 */
async function findVisibleApplication(id, user, include = listInclude) {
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

// ---------------------------------------------------------------------------
// GET /api/applications — search, filter, sort, paginate, all in the database (Goal 6)
// ---------------------------------------------------------------------------
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = req.query;
    const page = readPositiveInt(q.page, 'page', { defaultValue: 1 });
    const limit = readPositiveInt(q.limit, 'limit', { defaultValue: 10, max: MAX_PAGE_SIZE });
    const sortBy = readEnum(q.sortBy, SORT_FIELDS, 'sortBy') || 'createdAt';
    const sortOrder = readEnum(q.sortOrder, ['asc', 'desc'], 'sortOrder') || 'desc';
    const stage = readEnum(q.stage, STAGES, 'stage');
    if (q.jobOpeningId !== undefined && !isUuid(q.jobOpeningId)) {
      throw badRequest('jobOpeningId must be a valid UUID');
    }

    const and = [visibilityFilter(req.user)];

    const search = typeof q.search === 'string' ? q.search.trim() : '';
    if (search) {
      and.push({
        OR: [
          { candidateName: { contains: search, mode: 'insensitive' } },
          { candidateEmail: { contains: search, mode: 'insensitive' } },
        ],
      });
    }
    if (q.jobOpeningId) and.push({ jobOpeningId: q.jobOpeningId });
    if (stage) and.push({ currentStage: stage });
    if (typeof q.source === 'string' && q.source.trim()) {
      and.push({ source: { equals: q.source.trim(), mode: 'insensitive' } });
    }
    // Archived openings are hidden from default views (Goal 2), unless the
    // caller asks for them or is looking at one specific opening.
    if (q.includeArchived !== 'true' && !q.jobOpeningId) {
      and.push({ jobOpening: { isArchived: false } });
    }

    const where = { AND: and };
    const [total, rows] = await Promise.all([
      prisma.application.count({ where }),
      prisma.application.findMany({
        where,
        include: listInclude,
        // id as a tie-breaker keeps pagination stable when sort values are equal.
        orderBy: [{ [sortBy]: sortOrder }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    res.json({ data: rows.map(shape), total, page, limit, totalPages: Math.ceil(total / limit) });
  })
);

// ---------------------------------------------------------------------------
// GET /api/applications/:id — details + full timeline (Goal 9, read side)
// ---------------------------------------------------------------------------
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const application = await findVisibleApplication(req.params.id, req.user, {
      ...listInclude,
      timelineEvents: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { actor: { select: { id: true, name: true, role: true } } },
      },
    });
    res.json({ data: shape(application) });
  })
);

// ---------------------------------------------------------------------------
// POST /api/applications — create + CREATED timeline event, atomically
// ---------------------------------------------------------------------------
router.post(
  '/',
  recruiterOnly,
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const jobOpeningId = requireUuid(body.jobOpeningId, 'jobOpeningId');
    const data = {
      jobOpeningId,
      candidateName: readString(body, 'candidateName', { required: true, max: 200 }),
      candidateEmail: readEmail(body, 'candidateEmail', { required: true }),
      source: readString(body, 'source', { required: true, max: 100 }),
      notes: readString(body, 'notes', { nullable: true }) ?? null,
    };

    const opening = await prisma.jobOpening.findUnique({ where: { id: jobOpeningId } });
    if (!opening) throw badRequest('Job opening does not exist');
    if (opening.isArchived) throw badRequest('Cannot add applications to an archived job opening');
    if (opening.status !== 'OPEN') throw badRequest('Cannot add applications to a closed job opening');

    const created = await prisma.$transaction(async (tx) => {
      const application = await tx.application.create({ data });
      await tx.timelineEvent.create({
        data: {
          applicationId: application.id,
          actorId: req.user.id,
          eventType: 'CREATED',
          toStage: 'APPLIED',
        },
      });
      return tx.application.findUnique({ where: { id: application.id }, include: listInclude });
    });

    res.status(201).json({ data: shape(created) });
  })
);

// ---------------------------------------------------------------------------
// PATCH /api/applications/:id — candidate details only, never the stage
// ---------------------------------------------------------------------------
router.patch(
  '/:id',
  recruiterOnly,
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const pipelineField = PIPELINE_FIELDS.find((f) => f in body);
    if (pipelineField) {
      throw badRequest(`${pipelineField} cannot be edited here; use the pipeline stage endpoints`);
    }
    if ('jobOpeningId' in body) {
      throw badRequest('An application cannot be moved to a different job opening');
    }

    const data = compact({
      candidateName: readString(body, 'candidateName', { max: 200 }),
      candidateEmail: readEmail(body, 'candidateEmail'),
      source: readString(body, 'source', { max: 100 }),
      notes: readString(body, 'notes', { nullable: true }),
    });
    if (Object.keys(data).length === 0) {
      throw badRequest('Provide at least one of: candidateName, candidateEmail, source, notes');
    }

    await findVisibleApplication(req.params.id, req.user);
    const updated = await prisma.application.update({ where: { id: req.params.id }, data, include: listInclude });
    res.json({ data: shape(updated) });
  })
);

// ---------------------------------------------------------------------------
// Interview panel (Goal 5)
// ---------------------------------------------------------------------------
router.post(
  '/:id/interviewers',
  recruiterOnly,
  asyncHandler(async (req, res) => {
    const applicationId = req.params.id;
    const { interviewerIds } = req.body || {};

    if (!Array.isArray(interviewerIds) || interviewerIds.length === 0) {
      throw badRequest('interviewerIds must be a non-empty array of user IDs');
    }
    if (interviewerIds.length > 50) throw badRequest('Assign at most 50 interviewers at a time');
    const malformed = interviewerIds.filter((id) => !isUuid(id));
    if (malformed.length) throw badRequest('Every interviewer ID must be a valid UUID', { invalidIds: malformed });

    const ids = [...new Set(interviewerIds)];
    await findVisibleApplication(applicationId, req.user);

    // Only real users with the INTERVIEWER role may sit on a panel.
    const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, role: true } });
    const roleById = new Map(users.map((u) => [u.id, u.role]));
    const unknownIds = ids.filter((id) => !roleById.has(id));
    const notInterviewerIds = ids.filter((id) => roleById.has(id) && roleById.get(id) !== 'INTERVIEWER');
    if (unknownIds.length || notInterviewerIds.length) {
      throw badRequest('Only users with the INTERVIEWER role can be assigned', {
        ...(unknownIds.length && { unknownIds }),
        ...(notInterviewerIds.length && { notInterviewerIds }),
      });
    }

    // Re-assigning someone already on the panel is a no-op, not an error.
    const existing = await prisma.applicationInterviewer.findMany({
      where: { applicationId, interviewerId: { in: ids } },
      select: { interviewerId: true },
    });
    const alreadyAssigned = existing.map((e) => e.interviewerId);
    const added = ids.filter((id) => !alreadyAssigned.includes(id));

    if (added.length) {
      await prisma.applicationInterviewer.createMany({
        data: added.map((interviewerId) => ({ applicationId, interviewerId })),
        skipDuplicates: true, // guards against a concurrent request assigning the same person
      });
    }

    const application = await prisma.application.findUnique({ where: { id: applicationId }, include: listInclude });
    res.json({ data: shape(application), added, alreadyAssigned });
  })
);

router.delete(
  '/:id/interviewers/:interviewerId',
  recruiterOnly,
  asyncHandler(async (req, res) => {
    const { id: applicationId, interviewerId } = req.params;
    requireUuid(interviewerId, 'interviewerId');
    await findVisibleApplication(applicationId, req.user);

    const { count } = await prisma.applicationInterviewer.deleteMany({ where: { applicationId, interviewerId } });
    if (count === 0) throw notFound('That interviewer is not assigned to this application');

    const application = await prisma.application.findUnique({ where: { id: applicationId }, include: listInclude });
    res.json({ data: shape(application) });
  })
);

module.exports = router;
