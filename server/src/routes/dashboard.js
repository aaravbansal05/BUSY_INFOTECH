const express = require('express');
const { asyncHandler } = require('../lib/http');
const { requireAuth } = require('../middleware/auth');
const { getDashboard } = require('../services/dashboardService');

const router = express.Router();

// Both roles: recruiters get org-wide numbers, interviewers get numbers scoped
// to their own assigned applications (the service applies the scope).
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await getDashboard(req.user));
  })
);

module.exports = router;
