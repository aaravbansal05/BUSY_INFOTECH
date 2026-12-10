/**
 * /api/applications — thin HTTP layer. Rules live in src/services/.
 */
const express = require('express');
const { asyncHandler } = require('../lib/http');
const { requireAuth, requireRole } = require('../middleware/auth');
const { applicationInclude, shapeApplication, findVisibleApplication, loadApplication } = require('../services/accessService');
const applications = require('../services/applicationService');
const { applyTransition } = require('../services/pipelineService');
const { runBulk } = require('../services/bulkService');
const { addFeedback } = require('../services/feedbackService');
const { buildPipelineCsv } = require('../services/exportService');

const router = express.Router();
router.use(requireAuth);

const recruiterOnly = requireRole('RECRUITER');

// --- Collection-level routes (declared before /:id) -------------------------

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await applications.listApplications(req.query, req.user));
  })
);

router.get(
  '/meta/sources',
  asyncHandler(async (req, res) => {
    res.json({ data: await applications.listSources(req.user) });
  })
);

router.post(
  '/',
  recruiterOnly,
  asyncHandler(async (req, res) => {
    res.status(201).json({ data: await applications.createApplication(req.body || {}, req.user.id) });
  })
);

// Goal 7: per-candidate partial success, never all-or-nothing.
router.post(
  '/bulk',
  recruiterOnly,
  asyncHandler(async (req, res) => {
    res.json(await runBulk(req.body, req.user.id));
  })
);

router.get(
  '/export/csv',
  recruiterOnly,
  asyncHandler(async (req, res) => {
    const { csv } = await buildPipelineCsv();
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="pipeline-snapshot.csv"');
    res.send(csv);
  })
);

// --- Single application -----------------------------------------------------

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const application = await findVisibleApplication(req.params.id, req.user, {
      ...applicationInclude,
      timelineEvents: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { actor: { select: { id: true, name: true, role: true } } },
      },
    });
    res.json({ data: shapeApplication(application) });
  })
);

router.patch(
  '/:id',
  recruiterOnly,
  asyncHandler(async (req, res) => {
    await findVisibleApplication(req.params.id, req.user);
    res.json({ data: await applications.updateApplication(req.params.id, req.body || {}) });
  })
);

// --- Pipeline moves (Goal 4) ------------------------------------------------

function transitionRoute(action) {
  return asyncHandler(async (req, res) => {
    await findVisibleApplication(req.params.id, req.user);
    const body = req.body || {};
    const comment = typeof body.comment === 'string' && body.comment.trim() ? body.comment.trim() : undefined;
    const { fromStage, toStage } = await applyTransition(req.params.id, action, req.user.id, {
      comment,
      toStage: action === 'ADVANCE' ? body.toStage : undefined,
    });
    res.json({ data: await loadApplication(req.params.id), fromStage, toStage });
  });
}

router.post('/:id/advance', recruiterOnly, transitionRoute('ADVANCE'));
router.post('/:id/reject', recruiterOnly, transitionRoute('REJECT'));
router.post('/:id/reinstate', recruiterOnly, transitionRoute('REINSTATE'));

// --- Feedback (Goal 9): append-only; assigned interviewers and recruiters ----

router.post(
  '/:id/feedback',
  asyncHandler(async (req, res) => {
    await findVisibleApplication(req.params.id, req.user);
    res.status(201).json({ data: await addFeedback(req.params.id, req.user.id, req.body) });
  })
);

// --- Interview panel (Goal 5) -----------------------------------------------

router.post(
  '/:id/interviewers',
  recruiterOnly,
  asyncHandler(async (req, res) => {
    await findVisibleApplication(req.params.id, req.user);
    res.json(await applications.assignInterviewers(req.params.id, (req.body || {}).interviewerIds));
  })
);

router.delete(
  '/:id/interviewers/:interviewerId',
  recruiterOnly,
  asyncHandler(async (req, res) => {
    await findVisibleApplication(req.params.id, req.user);
    res.json({ data: await applications.unassignInterviewer(req.params.id, req.params.interviewerId) });
  })
);

module.exports = router;
