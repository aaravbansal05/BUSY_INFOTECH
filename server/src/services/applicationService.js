/**
 * Application CRUD, list queries and interview panel (Goals 3, 5, 6).
 * Stage changes live in pipelineService; this module never touches stages.
 */
const prisma = require('../lib/prisma');
const { badRequest, notFound } = require('../lib/http');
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
const { applicationInclude, shapeApplication, visibilityFilter, loadApplication } = require('./accessService');

const SORT_FIELDS = ['createdAt', 'currentStage', 'updatedAt'];
const MAX_PAGE_SIZE = 100;
const PIPELINE_FIELDS = ['currentStage', 'previousStage', 'stageEnteredAt'];

/** Search, filter, sort and paginate entirely in the database (Goal 6). */
async function listApplications(query, user) {
  const page = readPositiveInt(query.page, 'page', { defaultValue: 1 });
  const limit = readPositiveInt(query.limit, 'limit', { defaultValue: 10, max: MAX_PAGE_SIZE });
  const sortBy = readEnum(query.sortBy, SORT_FIELDS, 'sortBy') || 'createdAt';
  const sortOrder = readEnum(query.sortOrder, ['asc', 'desc'], 'sortOrder') || 'desc';
  const stage = readEnum(query.stage, STAGES, 'stage');
  if (query.jobOpeningId !== undefined && !isUuid(query.jobOpeningId)) {
    throw badRequest('jobOpeningId must be a valid UUID');
  }

  const and = [visibilityFilter(user)];

  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) {
    and.push({
      OR: [
        { candidateName: { contains: search, mode: 'insensitive' } },
        { candidateEmail: { contains: search, mode: 'insensitive' } },
      ],
    });
  }
  if (query.jobOpeningId) and.push({ jobOpeningId: query.jobOpeningId });
  if (stage) and.push({ currentStage: stage });
  if (typeof query.source === 'string' && query.source.trim()) {
    and.push({ source: { equals: query.source.trim(), mode: 'insensitive' } });
  }
  // Archived openings are hidden from default views (Goal 2), unless the
  // caller asks for them or is looking at one specific opening.
  if (query.includeArchived !== 'true' && !query.jobOpeningId) {
    and.push({ jobOpening: { isArchived: false } });
  }

  const where = { AND: and };
  const [total, rows] = await Promise.all([
    prisma.application.count({ where }),
    prisma.application.findMany({
      where,
      include: applicationInclude,
      // id as a tie-breaker keeps pagination stable when sort values are equal.
      orderBy: [{ [sortBy]: sortOrder }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return { data: rows.map(shapeApplication), total, page, limit, totalPages: Math.ceil(total / limit) };
}

/** Distinct candidate sources the user can see, for the list's Source filter. */
async function listSources(user) {
  const rows = await prisma.application.findMany({
    where: visibilityFilter(user),
    distinct: ['source'],
    select: { source: true },
    orderBy: { source: 'asc' },
  });
  return rows.map((r) => r.source);
}

/** Creates the application and its CREATED timeline event atomically. */
async function createApplication(body, actorId) {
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

  const id = await prisma.$transaction(async (tx) => {
    const application = await tx.application.create({ data });
    await tx.timelineEvent.create({
      data: { applicationId: application.id, actorId, eventType: 'CREATED', toStage: 'APPLIED' },
    });
    return application.id;
  });
  return loadApplication(id);
}

/** Candidate details only; stage and opening are not editable here. */
async function updateApplication(id, body) {
  const pipelineField = PIPELINE_FIELDS.find((f) => f in body);
  if (pipelineField) {
    throw badRequest(`${pipelineField} cannot be edited here; use the advance, reject and reinstate actions`);
  }
  if ('jobOpeningId' in body) throw badRequest('An application cannot be moved to a different job opening');

  const data = compact({
    candidateName: readString(body, 'candidateName', { max: 200 }),
    candidateEmail: readEmail(body, 'candidateEmail'),
    source: readString(body, 'source', { max: 100 }),
    notes: readString(body, 'notes', { nullable: true }),
  });
  if (Object.keys(data).length === 0) {
    throw badRequest('Provide at least one of: candidateName, candidateEmail, source, notes');
  }

  await prisma.application.update({ where: { id }, data });
  return loadApplication(id);
}

/** Adds interviewers to a panel (Goal 5). Only INTERVIEWER-role users qualify. */
async function assignInterviewers(applicationId, interviewerIds) {
  if (!Array.isArray(interviewerIds) || interviewerIds.length === 0) {
    throw badRequest('interviewerIds must be a non-empty array of user IDs');
  }
  if (interviewerIds.length > 50) throw badRequest('Assign at most 50 interviewers at a time');
  const malformed = interviewerIds.filter((id) => !isUuid(id));
  if (malformed.length) throw badRequest('Every interviewer ID must be a valid UUID', { invalidIds: malformed });

  const ids = [...new Set(interviewerIds)];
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
  return { data: await loadApplication(applicationId), added, alreadyAssigned };
}

async function unassignInterviewer(applicationId, interviewerId) {
  requireUuid(interviewerId, 'interviewerId');
  const { count } = await prisma.applicationInterviewer.deleteMany({ where: { applicationId, interviewerId } });
  if (count === 0) throw notFound('That interviewer is not assigned to this application');
  return loadApplication(applicationId);
}

module.exports = {
  listApplications,
  listSources,
  createApplication,
  updateApplication,
  assignInterviewers,
  unassignInterviewer,
};
