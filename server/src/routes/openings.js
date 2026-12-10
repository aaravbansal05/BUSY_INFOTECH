const express = require('express');
const prisma = require('../lib/prisma');
const { asyncHandler, badRequest, notFound } = require('../lib/http');
const { JOB_STATUSES, requireUuid, readString, readEnum, compact } = require('../lib/validate');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Openings and their pipelines are recruiter-only (Goal 1).
router.use(requireAuth, requireRole('RECRUITER'));

const withCounts = { _count: { select: { applications: true } } };

function shape(opening) {
  const { _count, ...rest } = opening;
  return { ...rest, applicationCount: _count.applications };
}

async function findOpeningOr404(id) {
  requireUuid(id);
  const opening = await prisma.jobOpening.findUnique({ where: { id }, include: withCounts });
  if (!opening) throw notFound('Job opening not found');
  return opening;
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const includeArchived = req.query.includeArchived === 'true';
    const openings = await prisma.jobOpening.findMany({
      where: includeArchived ? {} : { isArchived: false },
      include: withCounts,
      orderBy: { createdAt: 'desc' },
    });
    res.json({ data: openings.map(shape) });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json({ data: shape(await findOpeningOr404(req.params.id)) });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const data = {
      title: readString(body, 'title', { required: true, max: 200 }),
      department: readString(body, 'department', { required: true, max: 100 }),
      description: readString(body, 'description', { required: true }),
      status: readEnum(body.status, JOB_STATUSES, 'status') || 'OPEN',
    };
    const opening = await prisma.jobOpening.create({ data, include: withCounts });
    res.status(201).json({ data: shape(opening) });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    if ('isArchived' in body) {
      throw badRequest('Use the /archive and /restore endpoints to change archive state');
    }
    const data = compact({
      title: readString(body, 'title', { max: 200 }),
      department: readString(body, 'department', { max: 100 }),
      description: readString(body, 'description'),
      status: readEnum(body.status, JOB_STATUSES, 'status'),
    });
    if (Object.keys(data).length === 0) {
      throw badRequest('Provide at least one of: title, department, description, status');
    }

    await findOpeningOr404(req.params.id);
    const opening = await prisma.jobOpening.update({ where: { id: req.params.id }, data, include: withCounts });
    res.json({ data: shape(opening) });
  })
);

// Archive / restore only flip the flag; applications are never touched (Goal 2).
function setArchived(isArchived) {
  return asyncHandler(async (req, res) => {
    await findOpeningOr404(req.params.id);
    const opening = await prisma.jobOpening.update({
      where: { id: req.params.id },
      data: { isArchived },
      include: withCounts,
    });
    res.json({ data: shape(opening) });
  });
}

router.patch('/:id/archive', setArchived(true));
router.patch('/:id/restore', setArchived(false));

module.exports = router;
