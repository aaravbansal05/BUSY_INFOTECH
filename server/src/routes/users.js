const express = require('express');
const prisma = require('../lib/prisma');
const { asyncHandler } = require('../lib/http');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth, requireRole('RECRUITER'));

// Who can be put on an interview panel.
router.get(
  '/interviewers',
  asyncHandler(async (req, res) => {
    const interviewers = await prisma.user.findMany({
      where: { role: 'INTERVIEWER' },
      select: { id: true, name: true, email: true },
      orderBy: { name: 'asc' },
    });
    res.json({ data: interviewers });
  })
);

module.exports = router;
