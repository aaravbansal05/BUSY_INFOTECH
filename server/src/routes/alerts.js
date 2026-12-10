const express = require('express');
const { asyncHandler } = require('../lib/http');
const { requireAuth, requireRole } = require('../middleware/auth');
const { listAlerts, dismissAlert } = require('../services/alertService');

const router = express.Router();
router.use(requireAuth, requireRole('RECRUITER'));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await listAlerts());
  })
);

router.post(
  '/:applicationId/dismiss',
  asyncHandler(async (req, res) => {
    res.json({ data: await dismissAlert(req.params.applicationId, req.user.id) });
  })
);

module.exports = router;
