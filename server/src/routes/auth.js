const express = require('express');
const bcrypt = require('bcryptjs');
const prisma = require('../lib/prisma');
const { asyncHandler, unauthorized } = require('../lib/http');
const { readEmail, readString } = require('../lib/validate');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

// Compared against when the email is unknown, so a missing user takes about
// as long as a wrong password and response timing doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const email = readEmail(body, 'email', { required: true });
    const password = readString(body, 'password', { required: true, max: 200 });

    const user = await prisma.user.findUnique({ where: { email } });
    const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !ok) throw unauthorized('Invalid email or password');

    const profile = { id: user.id, name: user.name, email: user.email, role: user.role };
    res.json({ token: signToken(profile), user: profile });
  })
);

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
