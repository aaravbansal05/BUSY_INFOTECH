/*
 * Demo seed for the hiring pipeline.
 *
 * Idempotent: users are upserted by email; every job opening, application and
 * its dependent rows are wiped and recreated on each run. All dates are relative
 * to "now", so stalled alerts and weekly charts look right whenever you reseed.
 *
 * Data is fully deterministic (no randomness) so a reseed always produces the
 * same pipeline.
 */
require('dotenv').config();

const { randomUUID } = require('crypto');
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();
const daysAgo = (d) => new Date(NOW - d * DAY);

const PIPELINE = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED'];
const DEMO_PASSWORD = 'Password123!';

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
const USERS = [
  { key: 'rec1', name: 'Aisha Recruiter', email: 'recruiter@busy.in', role: 'RECRUITER' },
  { key: 'rec2', name: 'Priya Sharma', email: 'priya.recruiter@busy.in', role: 'RECRUITER' },
  { key: 'int1', name: 'Rajesh Kumar', email: 'interviewer1@busy.in', role: 'INTERVIEWER' },
  { key: 'int2', name: 'Sunita Rao', email: 'interviewer2@busy.in', role: 'INTERVIEWER' },
  { key: 'int3', name: 'Amit Verma', email: 'interviewer3@busy.in', role: 'INTERVIEWER' },
];

// ---------------------------------------------------------------------------
// Job openings (3 open, 1 closed + archived)
// ---------------------------------------------------------------------------
const JOBS = [
  {
    key: 'backend',
    title: 'Senior Backend Engineer',
    department: 'Engineering',
    description:
      'Own core services for our accounting platform. Node.js/PostgreSQL, API design, and mentoring two junior engineers.',
    status: 'OPEN',
    isArchived: false,
    createdDaysAgo: 85,
  },
  {
    key: 'sales',
    title: 'Account Executive — SMB',
    department: 'Sales',
    description:
      'Run the full sales cycle for small and mid-sized businesses across North India. Quota-carrying role with a strong inbound pipeline.',
    status: 'OPEN',
    isArchived: false,
    createdDaysAgo: 75,
  },
  {
    key: 'support',
    title: 'Customer Support Specialist',
    department: 'Support',
    description:
      'Resolve product and billing queries over phone, chat and email. Hindi and English required; GST knowledge a plus.',
    status: 'OPEN',
    isArchived: false,
    createdDaysAgo: 65,
  },
  {
    key: 'frontend',
    title: 'Frontend Engineer (React)',
    department: 'Engineering',
    description:
      'Build the customer-facing dashboard in React. Position filled and closed in Q3.',
    status: 'CLOSED',
    isArchived: true,
    createdDaysAgo: 90,
  },
];

// ---------------------------------------------------------------------------
// Applications
//
// created  = days ago the application arrived
// stage    = current stage
// entered  = days ago it entered its current stage (drives stalled alerts)
// rejectedFrom = for REJECTED, the stage it was rejected from (previousStage)
// panel    = interviewer keys assigned
// reinstated = { rejectedDaysAgo } — was rejected then reinstated to its stage
//
// Stalled (active, 12–18 days in stage): Meera, Divya, Siddharth, Nikhil, Gaurav
// ---------------------------------------------------------------------------
const APPLICATIONS = [
  // Frontend (archived) — older history
  { name: 'Rohan Mehta', job: 'frontend', source: 'Referral', created: 80, stage: 'HIRED', entered: 40, panel: ['int1', 'int3'], notes: 'Referred by the mobile team lead.' },
  { name: 'Sneha Iyer', job: 'frontend', source: 'LinkedIn', created: 78, stage: 'REJECTED', rejectedFrom: 'INTERVIEW', entered: 55, panel: ['int1'] },
  { name: 'Karan Malhotra', job: 'frontend', source: 'Indeed', created: 74, stage: 'REJECTED', rejectedFrom: 'SCREENING', entered: 65 },

  // Senior Backend Engineer
  { name: 'Ananya Sharma', job: 'backend', source: 'LinkedIn', created: 70, stage: 'HIRED', entered: 20, panel: ['int1', 'int2'], notes: 'Accepted offer; joining in January.' },
  { name: 'Vikram Rao', job: 'backend', source: 'Referral', created: 63, stage: 'OFFER', entered: 8, panel: ['int1', 'int3'], notes: 'Negotiating notice period buy-out.' },
  { name: 'Meera Pillai', job: 'backend', source: 'Careers Page', created: 56, stage: 'INTERVIEW', entered: 15, panel: ['int2'] },
  { name: 'Arjun Nair', job: 'backend', source: 'Agency', created: 45, stage: 'REJECTED', rejectedFrom: 'OFFER', entered: 12, panel: ['int1', 'int2'], notes: 'Declined our compensation band.' },
  { name: 'Divya Krishnan', job: 'backend', source: 'LinkedIn', created: 35, stage: 'SCREENING', entered: 14, panel: ['int3'] },
  { name: 'Rahul Verma', job: 'backend', source: 'Indeed', created: 21, stage: 'INTERVIEW', entered: 5, panel: ['int1'] },
  { name: 'Ishaan Gupta', job: 'backend', source: 'Careers Page', created: 10, stage: 'SCREENING', entered: 4 },
  { name: 'Pooja Reddy', job: 'backend', source: 'Referral', created: 3, stage: 'APPLIED', entered: 3 },

  // Account Executive — SMB
  { name: 'Neha Kapoor', job: 'sales', source: 'LinkedIn', created: 66, stage: 'HIRED', entered: 6, panel: ['int2'] },
  { name: 'Siddharth Joshi', job: 'sales', source: 'Agency', created: 60, stage: 'OFFER', entered: 17, panel: ['int2', 'int3'], notes: 'Waiting on counter-offer from current employer.' },
  { name: 'Kavya Menon', job: 'sales', source: 'Indeed', created: 40, stage: 'REJECTED', rejectedFrom: 'APPLIED', entered: 33, notes: 'No B2B sales experience.' },
  { name: 'Aditya Bhatt', job: 'sales', source: 'Referral', created: 28, stage: 'INTERVIEW', entered: 6, panel: ['int2'] },
  { name: 'Tanvi Desai', job: 'sales', source: 'Careers Page', created: 18, stage: 'SCREENING', entered: 9 },
  { name: 'Nikhil Chawla', job: 'sales', source: 'LinkedIn', created: 13, stage: 'APPLIED', entered: 13 },
  { name: 'Riya Saxena', job: 'sales', source: 'Indeed', created: 5, stage: 'APPLIED', entered: 5 },
  { name: 'Manish Agarwal', job: 'sales', source: 'Careers Page', created: 1, stage: 'APPLIED', entered: 1 },

  // Customer Support Specialist
  { name: 'Fatima Khan', job: 'support', source: 'Referral', created: 59, stage: 'HIRED', entered: 9, panel: ['int3'] },
  { name: 'Harsh Patel', job: 'support', source: 'Indeed', created: 48, stage: 'INTERVIEW', entered: 3, panel: ['int3'], reinstated: { rejectedDaysAgo: 20 }, notes: 'Reinstated after the hiring manager re-reviewed his call recording.' },
  { name: 'Lakshmi Subramanian', job: 'support', source: 'Careers Page', created: 31, stage: 'REJECTED', rejectedFrom: 'SCREENING', entered: 22 },
  { name: 'Gaurav Singh', job: 'support', source: 'LinkedIn', created: 24, stage: 'SCREENING', entered: 16 },
  { name: 'Simran Kaur', job: 'support', source: 'Referral', created: 15, stage: 'INTERVIEW', entered: 2, panel: ['int1', 'int3'] },
  { name: 'Deepak Yadav', job: 'support', source: 'Agency', created: 7, stage: 'APPLIED', entered: 7 },
];

const REJECTION_REASONS = {
  APPLIED: 'Profile does not match the role requirements.',
  SCREENING: 'Screening call: expectations and role scope did not align.',
  INTERVIEW: 'Panel felt the technical depth was below the bar for this level.',
  OFFER: 'Candidate declined the offer.',
};

const FEEDBACK = [
  'Strong fundamentals and clear communication. Recommend moving forward.',
  'Good problem-solving; a little slow on the system-design portion. Leaning yes.',
  'Excellent culture fit, asked thoughtful questions about the team. Strong yes.',
  'Solid experience but vague on past ownership. Would like a second opinion.',
  'Handled the role-play confidently and recovered well from objections.',
  'Very customer-focused; resolved the mock ticket calmly and accurately.',
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function emailFor(name) {
  return `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`;
}

// Spread `count` timestamps evenly between `from` (exclusive) and `to` (inclusive).
function spread(from, to, count) {
  const out = [];
  for (let i = 1; i <= count; i += 1) {
    out.push(new Date(from.getTime() + ((to.getTime() - from.getTime()) * i) / count));
  }
  return out;
}

/**
 * Build the history of one application as an ordered list of events, plus the
 * moment it reached INTERVIEW (used for panel assignment and feedback).
 */
function buildHistory(app, recruiterIds) {
  const createdAt = daysAgo(app.created);
  const enteredAt = daysAgo(app.entered);
  let actorTurn = 0;
  const actor = () => recruiterIds[actorTurn++ % recruiterIds.length];

  const events = [{ eventType: 'CREATED', toStage: 'APPLIED', actorId: actor(), createdAt }];

  // Stages walked forward before the final state.
  const lastForwardStage = app.stage === 'REJECTED' ? app.rejectedFrom : app.stage;
  const forward = PIPELINE.slice(0, PIPELINE.indexOf(lastForwardStage) + 1);

  // Steps after creation: each forward transition, plus reject/reinstate.
  const steps = [];
  for (let i = 1; i < forward.length; i += 1) {
    steps.push({ eventType: 'STAGE_CHANGED', fromStage: forward[i - 1], toStage: forward[i] });
  }
  if (app.stage === 'REJECTED') {
    steps.push({
      eventType: 'REJECTED',
      fromStage: app.rejectedFrom,
      toStage: 'REJECTED',
      comment: REJECTION_REASONS[app.rejectedFrom],
    });
  }

  if (app.reinstated) {
    // Forward moves happen before the rejection; then reject; then reinstate.
    const rejectedAt = daysAgo(app.reinstated.rejectedDaysAgo);
    const times = spread(createdAt, rejectedAt, steps.length + 1);
    steps.forEach((s, i) => events.push({ ...s, actorId: actor(), createdAt: times[i] }));
    events.push({
      eventType: 'REJECTED',
      fromStage: app.stage,
      toStage: 'REJECTED',
      comment: REJECTION_REASONS[app.stage],
      actorId: actor(),
      createdAt: times[times.length - 1],
    });
    events.push({
      eventType: 'REINSTATED',
      fromStage: 'REJECTED',
      toStage: app.stage,
      comment: 'Re-reviewed with hiring manager; reinstating to previous stage.',
      actorId: actor(),
      createdAt: enteredAt,
    });
  } else if (steps.length > 0) {
    const times = spread(createdAt, enteredAt, steps.length);
    steps.forEach((s, i) => events.push({ ...s, actorId: actor(), createdAt: times[i] }));
  }

  const interviewEvent = events.find((e) => e.toStage === 'INTERVIEW');
  return { createdAt, enteredAt, events, interviewAt: interviewEvent ? interviewEvent.createdAt : null };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  console.log('Seeding users…');
  const userIds = {};
  for (const u of USERS) {
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, role: u.role, passwordHash },
      create: { name: u.name, email: u.email, role: u.role, passwordHash },
    });
    userIds[u.key] = user.id;
  }
  const recruiterIds = [userIds.rec1, userIds.rec2];

  console.log('Clearing existing pipeline data…');
  // Children first: timeline events deliberately have no cascade (history is append-only).
  await prisma.alertDismissal.deleteMany();
  await prisma.timelineEvent.deleteMany();
  await prisma.applicationInterviewer.deleteMany();
  await prisma.application.deleteMany();
  await prisma.jobOpening.deleteMany();

  console.log('Seeding job openings…');
  const jobIds = {};
  const jobRows = JOBS.map((j) => {
    const id = randomUUID();
    jobIds[j.key] = id;
    return {
      id,
      title: j.title,
      department: j.department,
      description: j.description,
      status: j.status,
      isArchived: j.isArchived,
      createdAt: daysAgo(j.createdDaysAgo),
      updatedAt: j.isArchived ? daysAgo(35) : daysAgo(j.createdDaysAgo),
    };
  });
  await prisma.jobOpening.createMany({ data: jobRows });

  console.log('Seeding applications, timelines and panels…');
  const applicationRows = [];
  const timelineRows = [];
  const panelRows = [];
  const appIdByName = {};
  let feedbackTurn = 0;

  for (const app of APPLICATIONS) {
    const id = randomUUID();
    appIdByName[app.name] = id;
    const { createdAt, enteredAt, events, interviewAt } = buildHistory(app, recruiterIds);

    // Panel: assigned when the candidate reached interview, or one day before
    // their current stage for candidates assigned ahead of the interview.
    const assignedAt = interviewAt || new Date(Math.max(createdAt.getTime(), enteredAt.getTime() - DAY));
    for (const key of app.panel || []) {
      panelRows.push({ applicationId: id, interviewerId: userIds[key], assignedAt });
    }

    // Feedback from each panelist who has actually interviewed the candidate.
    if (interviewAt) {
      const nextAfterInterview = events.find((e) => e.createdAt > interviewAt);
      const until = nextAfterInterview ? nextAfterInterview.createdAt : new Date(NOW);
      (app.panel || []).forEach((key, i) => {
        const at = new Date(
          interviewAt.getTime() + ((until.getTime() - interviewAt.getTime()) * (i + 1)) / ((app.panel.length + 1))
        );
        events.push({
          eventType: 'FEEDBACK',
          actorId: userIds[key],
          comment: FEEDBACK[feedbackTurn++ % FEEDBACK.length],
          createdAt: at,
        });
      });
    }

    const lastEventAt = events.reduce((max, e) => (e.createdAt > max ? e.createdAt : max), createdAt);

    applicationRows.push({
      id,
      jobOpeningId: jobIds[app.job],
      candidateName: app.name,
      candidateEmail: emailFor(app.name),
      source: app.source,
      notes: app.notes || null,
      currentStage: app.stage,
      previousStage: app.stage === 'REJECTED' ? app.rejectedFrom : null,
      stageEnteredAt: enteredAt,
      createdAt,
      updatedAt: lastEventAt,
    });

    for (const e of events) {
      timelineRows.push({
        id: randomUUID(),
        applicationId: id,
        actorId: e.actorId,
        eventType: e.eventType,
        fromStage: e.fromStage || null,
        toStage: e.toStage || null,
        comment: e.comment || null,
        createdAt: e.createdAt,
      });
    }
  }

  await prisma.application.createMany({ data: applicationRows });
  await prisma.timelineEvent.createMany({ data: timelineRows });
  await prisma.applicationInterviewer.createMany({ data: panelRows });

  // One dismissal for a stage Siddharth has since left: his OFFER-stage stall
  // should still alert, demonstrating that alerts return after an advance.
  await prisma.alertDismissal.create({
    data: {
      applicationId: appIdByName['Siddharth Joshi'],
      dismissedStage: 'INTERVIEW',
      dismissedById: userIds.rec1,
      dismissedAt: daysAgo(19), // ~12 days into his INTERVIEW stage
    },
  });

  const stalled = APPLICATIONS.filter(
    (a) => !['HIRED', 'REJECTED'].includes(a.stage) && a.entered > 10
  ).length;
  console.log(
    `Done: ${USERS.length} users, ${JOBS.length} job openings, ${applicationRows.length} applications, ` +
      `${timelineRows.length} timeline events, ${panelRows.length} panel assignments, ${stalled} stalled.`
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
