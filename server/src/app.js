/**
 * Builds the Express app without starting it, so the server entry point and
 * tooling (e.g. the verify script's route audit) can share one definition.
 */
const express = require('express');
const cors = require('cors');
const prisma = require('./lib/prisma');
const errorHandler = require('./middleware/errorHandler');
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const openingRoutes = require('./routes/openings');
const applicationRoutes = require('./routes/applications');
const dashboardRoutes = require('./routes/dashboard');
const alertRoutes = require('./routes/alerts');

const app = express();

// Expose Content-Disposition so the browser client can read the CSV filename.
app.use(cors({ exposedHeaders: ['Content-Disposition'] }));
app.use(express.json());

// Health check: confirms the process is up and the database is reachable.
app.get('/api/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', database: 'connected', timestamp: new Date().toISOString() });
  } catch (err) {
    console.error('Health check failed:', err.message);
    res.status(503).json({ status: 'error', database: 'unreachable' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/openings', openingRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/alerts', alertRoutes);

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use(errorHandler);

module.exports = app;
