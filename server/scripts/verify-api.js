/*
 * End-to-end check of auth, RBAC, openings, applications and panel APIs
 * against a running server and the real database.
 *
 *   1. npm start            (in another terminal; or set BASE_URL)
 *   2. npm run verify
 *
 * Expects the seed data (npx prisma db seed). Everything this script creates
 * is tagged "[verify]" / "verify+" and deleted at the end, even on failure.
 */
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const BASE_URL = process.env.BASE_URL || `http://localhost:${process.env.PORT || 5001}`;
const PASSWORD = 'Password123!';
const TAG = '[verify]';
const STAGE_ORDER = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED'];
const MISSING_UUID = '00000000-0000-4000-8000-000000000000';

let passed = 0;
const failures = [];

function check(name, condition, info) {
  if (condition) {
    passed += 1;
  } else {
    failures.push(name);
    console.log(`  ✗ ${name}${info !== undefined ? ` — ${JSON.stringify(info).slice(0, 300)}` : ''}`);
  }
}

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE_URL}/api${path}`, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* empty body */
  }
  return { status: res.status, body: json };
}

const expectStatus = (name, res, status) => check(`${name} → ${status}`, res.status === status, { got: res.status, body: res.body });

const isSorted = (values, cmp) => values.every((v, i) => i === 0 || cmp(values[i - 1], v) <= 0);

async function login(email) {
  const res = await api('POST', '/auth/login', { body: { email, password: PASSWORD } });
  if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.status}`);
  return res.body;
}

async function cleanup() {
  const apps = await prisma.application.findMany({
    where: { OR: [{ candidateEmail: { startsWith: 'verify+' } }, { jobOpening: { title: { startsWith: TAG } } }] },
    select: { id: true },
  });
  const ids = apps.map((a) => a.id);
  await prisma.alertDismissal.deleteMany({ where: { applicationId: { in: ids } } });
  await prisma.timelineEvent.deleteMany({ where: { applicationId: { in: ids } } });
  await prisma.applicationInterviewer.deleteMany({ where: { applicationId: { in: ids } } });
  await prisma.application.deleteMany({ where: { id: { in: ids } } });
  await prisma.jobOpening.deleteMany({ where: { title: { startsWith: TAG } } });
}

async function main() {
  await cleanup(); // leftovers from an interrupted run

  // -------------------------------------------------------------------------
  console.log('Auth');
  // -------------------------------------------------------------------------
  expectStatus('login wrong password', await api('POST', '/auth/login', { body: { email: 'recruiter@busy.in', password: 'nope' } }), 401);
  expectStatus('login unknown email', await api('POST', '/auth/login', { body: { email: 'ghost@busy.in', password: PASSWORD } }), 401);
  expectStatus('login missing password', await api('POST', '/auth/login', { body: { email: 'recruiter@busy.in' } }), 400);

  const rec = await login('recruiter@busy.in');
  const int1 = await login('interviewer1@busy.in');
  const int2 = await login('interviewer2@busy.in');
  check('login returns token + role', rec.token && rec.user.role === 'RECRUITER' && !('passwordHash' in rec.user));
  check('email login is case-insensitive', (await api('POST', '/auth/login', { body: { email: 'RECRUITER@busy.in', password: PASSWORD } })).status === 200);

  expectStatus('/me without token', await api('GET', '/auth/me'), 401);
  expectStatus('/me with garbage token', await api('GET', '/auth/me', { token: 'abc.def.ghi' }), 401);
  const me = await api('GET', '/auth/me', { token: int1.token });
  check('/me returns interviewer', me.status === 200 && me.body.user.email === 'interviewer1@busy.in' && me.body.user.role === 'INTERVIEWER');

  // -------------------------------------------------------------------------
  console.log('RBAC: interviewer is locked out of recruiter endpoints');
  // -------------------------------------------------------------------------
  expectStatus('interviewer GET /openings', await api('GET', '/openings', { token: int1.token }), 403);
  expectStatus('interviewer POST /openings', await api('POST', '/openings', { token: int1.token, body: { title: 'x', department: 'x', description: 'x' } }), 403);
  expectStatus('interviewer GET /users/interviewers', await api('GET', '/users/interviewers', { token: int1.token }), 403);
  expectStatus('interviewer POST /applications', await api('POST', '/applications', { token: int1.token, body: {} }), 403);
  expectStatus('anonymous GET /applications', await api('GET', '/applications'), 401);

  // -------------------------------------------------------------------------
  console.log('Interviewers list');
  // -------------------------------------------------------------------------
  const interviewers = await api('GET', '/users/interviewers', { token: rec.token });
  const dbInterviewerCount = await prisma.user.count({ where: { role: 'INTERVIEWER' } });
  check('recruiter lists every interviewer', interviewers.status === 200 && interviewers.body.data.length === dbInterviewerCount);
  check('interviewer list has no passwordHash', interviewers.body.data.every((u) => !('passwordHash' in u)));

  // -------------------------------------------------------------------------
  console.log('Job openings');
  // -------------------------------------------------------------------------
  const openings = await api('GET', '/openings', { token: rec.token });
  const dbActive = await prisma.jobOpening.count({ where: { isArchived: false } });
  const dbAll = await prisma.jobOpening.count();
  check('default list hides archived', openings.body.data.length === dbActive && openings.body.data.every((o) => !o.isArchived), openings.body.data.length);
  check('openings include applicationCount', openings.body.data.every((o) => Number.isInteger(o.applicationCount)));
  const withArchived = await api('GET', '/openings?includeArchived=true', { token: rec.token });
  check('includeArchived=true shows all', withArchived.body.data.length === dbAll);

  expectStatus('create opening missing title', await api('POST', '/openings', { token: rec.token, body: { department: 'QA', description: 'd' } }), 400);
  expectStatus('create opening bad status', await api('POST', '/openings', { token: rec.token, body: { title: `${TAG} x`, department: 'QA', description: 'd', status: 'PAUSED' } }), 400);
  const created = await api('POST', '/openings', { token: rec.token, body: { title: `${TAG} QA Engineer`, department: 'Engineering', description: 'Test opening' } });
  expectStatus('create opening', created, 201);
  const opening = created.body.data;
  check('new opening defaults to OPEN, not archived', opening.status === 'OPEN' && opening.isArchived === false);

  const edited = await api('PATCH', `/openings/${opening.id}`, { token: rec.token, body: { title: `${TAG} QA Engineer II`, department: 'Quality' } });
  check('edit opening', edited.status === 200 && edited.body.data.title === `${TAG} QA Engineer II` && edited.body.data.department === 'Quality');
  expectStatus('edit opening bad status', await api('PATCH', `/openings/${opening.id}`, { token: rec.token, body: { status: 'nope' } }), 400);
  expectStatus('edit opening empty body', await api('PATCH', `/openings/${opening.id}`, { token: rec.token, body: {} }), 400);
  expectStatus('edit isArchived via PATCH', await api('PATCH', `/openings/${opening.id}`, { token: rec.token, body: { isArchived: true } }), 400);
  expectStatus('edit missing opening', await api('PATCH', `/openings/${MISSING_UUID}`, { token: rec.token, body: { title: 'x' } }), 404);
  expectStatus('edit malformed id', await api('PATCH', '/openings/not-a-uuid', { token: rec.token, body: { title: 'x' } }), 400);

  // -------------------------------------------------------------------------
  console.log('Create / edit applications');
  // -------------------------------------------------------------------------
  const newApp = {
    jobOpeningId: opening.id,
    candidateName: 'Verify Candidate',
    candidateEmail: 'verify+candidate@example.com',
    source: 'LinkedIn',
    notes: 'created by verify script',
  };
  expectStatus('create app missing email', await api('POST', '/applications', { token: rec.token, body: { ...newApp, candidateEmail: undefined } }), 400);
  expectStatus('create app invalid email', await api('POST', '/applications', { token: rec.token, body: { ...newApp, candidateEmail: 'not-an-email' } }), 400);
  expectStatus('create app unknown opening', await api('POST', '/applications', { token: rec.token, body: { ...newApp, jobOpeningId: MISSING_UUID } }), 400);

  const createdApp = await api('POST', '/applications', { token: rec.token, body: newApp });
  expectStatus('create application', createdApp, 201);
  const app = createdApp.body.data;
  check('new application starts at APPLIED', app.currentStage === 'APPLIED' && app.jobOpening.id === opening.id);

  const events = await prisma.timelineEvent.findMany({ where: { applicationId: app.id } });
  check(
    'CREATED timeline event written with actor',
    events.length === 1 && events[0].eventType === 'CREATED' && events[0].toStage === 'APPLIED' && events[0].actorId === rec.user.id,
    events
  );

  expectStatus('PATCH currentStage refused', await api('PATCH', `/applications/${app.id}`, { token: rec.token, body: { currentStage: 'HIRED' } }), 400);
  expectStatus('PATCH jobOpeningId refused', await api('PATCH', `/applications/${app.id}`, { token: rec.token, body: { jobOpeningId: MISSING_UUID } }), 400);
  expectStatus('PATCH empty body refused', await api('PATCH', `/applications/${app.id}`, { token: rec.token, body: {} }), 400);
  const patched = await api('PATCH', `/applications/${app.id}`, { token: rec.token, body: { notes: 'updated', source: 'Referral' } });
  check('PATCH candidate details', patched.status === 200 && patched.body.data.notes === 'updated' && patched.body.data.source === 'Referral' && patched.body.data?.currentStage === 'APPLIED');
  const cleared = await api('PATCH', `/applications/${app.id}`, { token: rec.token, body: { notes: null } });
  check('PATCH can clear notes', cleared.status === 200 && cleared.body.data.notes === null);
  expectStatus('interviewer PATCH application', await api('PATCH', `/applications/${app.id}`, { token: int1.token, body: { notes: 'x' } }), 403);

  // -------------------------------------------------------------------------
  console.log('Interview panel');
  // -------------------------------------------------------------------------
  const ids = Object.fromEntries((await prisma.user.findMany()).map((u) => [u.email, u.id]));
  const i1 = ids['interviewer1@busy.in'];
  const i2 = ids['interviewer2@busy.in'];

  expectStatus('interviewer1 cannot see unassigned app', await api('GET', `/applications/${app.id}`, { token: int1.token }), 403);

  const assignRecruiter = await api('POST', `/applications/${app.id}/interviewers`, { token: rec.token, body: { interviewerIds: [i1, ids['priya.recruiter@busy.in']] } });
  check('assigning a recruiter → 400 naming the id', assignRecruiter.status === 400 && assignRecruiter.body.details?.notInterviewerIds?.[0] === ids['priya.recruiter@busy.in'], assignRecruiter.body);
  const assignUnknown = await api('POST', `/applications/${app.id}/interviewers`, { token: rec.token, body: { interviewerIds: [MISSING_UUID] } });
  check('assigning unknown user → 400', assignUnknown.status === 400 && assignUnknown.body.details?.unknownIds?.[0] === MISSING_UUID, assignUnknown.body);
  expectStatus('assigning malformed id', await api('POST', `/applications/${app.id}/interviewers`, { token: rec.token, body: { interviewerIds: ['abc'] } }), 400);
  expectStatus('assigning empty list', await api('POST', `/applications/${app.id}/interviewers`, { token: rec.token, body: { interviewerIds: [] } }), 400);
  check('rejected batch assigned nobody', (await prisma.applicationInterviewer.count({ where: { applicationId: app.id } })) === 0);
  expectStatus('interviewer cannot assign', await api('POST', `/applications/${app.id}/interviewers`, { token: int1.token, body: { interviewerIds: [i1] } }), 403);

  const assigned = await api('POST', `/applications/${app.id}/interviewers`, { token: rec.token, body: { interviewerIds: [i1, i1, i2] } });
  check('assign two interviewers (with duplicate in request)', assigned.status === 200 && assigned.body.added.length === 2 && assigned.body.data.interviewers.length === 2, assigned.body);
  const reassigned = await api('POST', `/applications/${app.id}/interviewers`, { token: rec.token, body: { interviewerIds: [i1] } });
  check('re-assigning is a graceful no-op', reassigned.status === 200 && reassigned.body.added.length === 0 && reassigned.body.alreadyAssigned[0] === i1);

  const visible = await api('GET', `/applications/${app.id}`, { token: int1.token });
  check('assigned interviewer can now open the application', visible.status === 200 && visible.body.data.id === app.id);
  const int1List = await api('GET', `/applications?search=verify%2Bcandidate`, { token: int1.token });
  check('…and it appears in their list', int1List.body.total === 1);

  expectStatus('interviewer cannot unassign', await api('DELETE', `/applications/${app.id}/interviewers/${i2}`, { token: int1.token }), 403);
  const unassigned = await api('DELETE', `/applications/${app.id}/interviewers/${i1}`, { token: rec.token });
  check('unassign interviewer1', unassigned.status === 200 && unassigned.body.data.interviewers.every((i) => i.id !== i1));
  expectStatus('unassign again', await api('DELETE', `/applications/${app.id}/interviewers/${i1}`, { token: rec.token }), 404);
  expectStatus('interviewer1 loses access after unassign', await api('GET', `/applications/${app.id}`, { token: int1.token }), 403);
  check('interviewer2 still has access', (await api('GET', `/applications/${app.id}`, { token: int2.token })).status === 200);

  // -------------------------------------------------------------------------
  console.log('Archive / restore / close keep applications intact');
  // -------------------------------------------------------------------------
  const archived = await api('PATCH', `/openings/${opening.id}/archive`, { token: rec.token });
  check('archive opening', archived.status === 200 && archived.body.data.isArchived === true && archived.body.data.applicationCount === 1);
  check('archived opening hidden from default list', !(await api('GET', '/openings', { token: rec.token })).body.data.some((o) => o.id === opening.id));
  check('application still exists after archive', (await prisma.application.count({ where: { id: app.id } })) === 1);
  check('archived app hidden from default application list', (await api('GET', '/applications?search=verify%2Bcandidate', { token: rec.token })).body.total === 0);
  check('archived app visible with includeArchived', (await api('GET', '/applications?search=verify%2Bcandidate&includeArchived=true', { token: rec.token })).body.total === 1);
  expectStatus('cannot add application to archived opening', await api('POST', '/applications', { token: rec.token, body: { ...newApp, candidateEmail: 'verify+2@example.com' } }), 400);

  const restored = await api('PATCH', `/openings/${opening.id}/restore`, { token: rec.token });
  check('restore opening', restored.status === 200 && restored.body.data.isArchived === false && restored.body.data.applicationCount === 1);

  const closed = await api('PATCH', `/openings/${opening.id}`, { token: rec.token, body: { status: 'CLOSED' } });
  check('close opening', closed.status === 200 && closed.body.data.status === 'CLOSED');
  expectStatus('cannot add application to closed opening', await api('POST', '/applications', { token: rec.token, body: { ...newApp, candidateEmail: 'verify+3@example.com' } }), 400);
  await cleanup(); // the remaining checks compare against the seed data only

  // -------------------------------------------------------------------------
  console.log('Application list: interviewer visibility');
  // -------------------------------------------------------------------------
  for (const [label, who] of [['interviewer1', int1], ['interviewer2', int2]]) {
    const list = await api('GET', '/applications?limit=100&includeArchived=true', { token: who.token });
    const dbCount = await prisma.applicationInterviewer.count({ where: { interviewerId: who.user.id } });
    check(`${label} sees exactly their assigned applications`, list.body.total === dbCount, { api: list.body.total, db: dbCount });
    check(`${label} list contains only their applications`, list.body.data.every((a) => a.interviewers.some((i) => i.id === who.user.id)));
  }
  const unassignedSeed = await prisma.application.findFirst({ where: { interviewers: { none: { interviewerId: int1.user.id } } } });
  expectStatus('interviewer1 GET unassigned seeded application', await api('GET', `/applications/${unassignedSeed.id}`, { token: int1.token }), 403);
  expectStatus('GET missing application', await api('GET', `/applications/${MISSING_UUID}`, { token: rec.token }), 404);
  expectStatus('GET malformed application id', await api('GET', '/applications/123', { token: rec.token }), 400);

  // -------------------------------------------------------------------------
  console.log('Application list: search, filter, sort, paginate');
  // -------------------------------------------------------------------------
  const notArchived = { jobOpening: { isArchived: false } };
  const def = await api('GET', '/applications', { token: rec.token });
  const dbDefault = await prisma.application.count({ where: notArchived });
  check('default list: total excludes archived openings', def.body.total === dbDefault, { api: def.body.total, db: dbDefault });
  check('default page size 10, page 1', def.body.data.length === Math.min(10, dbDefault) && def.body.page === 1);
  check('totalPages correct', def.body.totalPages === Math.ceil(dbDefault / 10));
  check('rows include job title and interviewers', def.body.data.every((a) => a.jobOpening?.title && Array.isArray(a.interviewers)));
  check('includeArchived=true counts everything', (await api('GET', '/applications?includeArchived=true', { token: rec.token })).body.total === (await prisma.application.count()));

  const byName = await api('GET', '/applications?search=PILLAI', { token: rec.token });
  check('search by name is case-insensitive', byName.body.total === 1 && byName.body.data[0].candidateName === 'Meera Pillai', byName.body);
  const byEmail = await api('GET', '/applications?search=kaur%40example', { token: rec.token });
  check('search by email', byEmail.body.total === 1 && byEmail.body.data[0].candidateEmail.includes('kaur@example'));
  check('search with no match', (await api('GET', '/applications?search=zzzz-nobody', { token: rec.token })).body.total === 0);

  const screening = await api('GET', '/applications?stage=SCREENING&limit=100', { token: rec.token });
  const dbScreening = await prisma.application.count({ where: { ...notArchived, currentStage: 'SCREENING' } });
  check('stage filter', screening.body.total === dbScreening && screening.body.data.every((a) => a.currentStage === 'SCREENING'));
  expectStatus('invalid stage', await api('GET', '/applications?stage=LIMBO', { token: rec.token }), 400);

  const referral = await api('GET', '/applications?source=referral&limit=100', { token: rec.token });
  const dbReferral = await prisma.application.count({ where: { ...notArchived, source: 'Referral' } });
  check('source filter (case-insensitive)', referral.body.total === dbReferral && referral.body.data.every((a) => a.source === 'Referral'));

  const archivedOpening = await prisma.jobOpening.findFirst({ where: { isArchived: true } });
  const byJob = await api('GET', `/applications?jobOpeningId=${archivedOpening.id}`, { token: rec.token });
  check('jobOpeningId filter (shows that opening even if archived)', byJob.body.total === (await prisma.application.count({ where: { jobOpeningId: archivedOpening.id } })) && byJob.body.data.every((a) => a.jobOpening.id === archivedOpening.id));
  expectStatus('malformed jobOpeningId', await api('GET', '/applications?jobOpeningId=xyz', { token: rec.token }), 400);

  const combo = await api('GET', '/applications?stage=APPLIED&source=careers%20page&search=a&limit=100', { token: rec.token });
  check('combined filters all apply', combo.body.data.every((a) => a.currentStage === 'APPLIED' && a.source === 'Careers Page' && /a/i.test(a.candidateName + a.candidateEmail)));

  const createdAsc = await api('GET', '/applications?sortBy=createdAt&sortOrder=asc&limit=100', { token: rec.token });
  check('sort createdAt asc', isSorted(createdAsc.body.data.map((a) => a.createdAt), (x, y) => new Date(x) - new Date(y)));
  const createdDesc = await api('GET', '/applications?limit=100', { token: rec.token });
  check('default sort createdAt desc', isSorted(createdDesc.body.data.map((a) => a.createdAt), (x, y) => new Date(y) - new Date(x)));
  const updatedDesc = await api('GET', '/applications?sortBy=updatedAt&sortOrder=desc&limit=100', { token: rec.token });
  check('sort updatedAt desc', isSorted(updatedDesc.body.data.map((a) => a.updatedAt), (x, y) => new Date(y) - new Date(x)));
  const stageAsc = await api('GET', '/applications?sortBy=currentStage&sortOrder=asc&limit=100', { token: rec.token });
  check('sort by stage follows pipeline order', isSorted(stageAsc.body.data.map((a) => STAGE_ORDER.indexOf(a.currentStage)), (x, y) => x - y), stageAsc.body.data.map((a) => a.currentStage));
  expectStatus('invalid sortBy', await api('GET', '/applications?sortBy=candidateName', { token: rec.token }), 400);
  expectStatus('invalid sortOrder', await api('GET', '/applications?sortOrder=up', { token: rec.token }), 400);

  const seen = new Set();
  const pageSize = 4;
  const first = await api('GET', `/applications?limit=${pageSize}&page=1`, { token: rec.token });
  for (let p = 1; p <= first.body.totalPages; p += 1) {
    const pg = await api('GET', `/applications?limit=${pageSize}&page=${p}`, { token: rec.token });
    pg.body.data.forEach((a) => seen.add(a.id));
  }
  check('paging through every page returns each row exactly once', seen.size === first.body.total, { seen: seen.size, total: first.body.total });
  const beyond = await api('GET', `/applications?limit=${pageSize}&page=${first.body.totalPages + 1}`, { token: rec.token });
  check('page past the end is empty but keeps total', beyond.status === 200 && beyond.body.data.length === 0 && beyond.body.total === first.body.total);
  expectStatus('limit=0', await api('GET', '/applications?limit=0', { token: rec.token }), 400);
  expectStatus('page=abc', await api('GET', '/applications?page=abc', { token: rec.token }), 400);
  check('limit is capped at 100', (await api('GET', '/applications?limit=5000', { token: rec.token })).body.limit === 100);

  const recSources = await api('GET', '/applications/meta/sources', { token: rec.token });
  const dbSources = (await prisma.application.findMany({ distinct: ['source'], select: { source: true } })).map((r) => r.source).sort();
  check('sources lists every distinct source', JSON.stringify(recSources.body.data) === JSON.stringify(dbSources), recSources.body);
  const intSources = await api('GET', '/applications/meta/sources', { token: int1.token });
  const int1Sources = (await prisma.application.findMany({ where: { interviewers: { some: { interviewerId: int1.user.id } } }, distinct: ['source'], select: { source: true } })).map((r) => r.source).sort();
  check('interviewer sources scoped to assigned apps', JSON.stringify(intSources.body.data) === JSON.stringify(int1Sources));

  // -------------------------------------------------------------------------
  console.log('Application detail + timeline');
  // -------------------------------------------------------------------------
  const harsh = await prisma.application.findFirst({ where: { candidateName: 'Harsh Patel' } });
  const detail = await api('GET', `/applications/${harsh.id}`, { token: rec.token });
  const tl = detail.body.data?.timelineEvents;
  check('detail includes timeline', detail.status === 200 && tl.length === (await prisma.timelineEvent.count({ where: { applicationId: harsh.id } })));
  check('timeline is chronological', isSorted(tl.map((e) => e.createdAt), (x, y) => new Date(x) - new Date(y)));
  check('timeline events include actor name and role', tl.every((e) => e.actor?.name && e.actor?.role));
  check('timeline shows rejection and reinstatement', tl.some((e) => e.eventType === 'REJECTED') && tl.some((e) => e.eventType === 'REINSTATED'));

  await step3Checks({ rec, int1, int2 });
}

// ===========================================================================
// Step 3: pipeline, feedback, immutability, bulk, CSV, dashboard, alerts
// ===========================================================================

const DAY = 24 * 60 * 60 * 1000;
const ACTIVE = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER'];
const CSV_COLUMNS = [
  'Application ID', 'Candidate Name', 'Candidate Email', 'Job Opening', 'Department',
  'Current Stage', 'Source', 'Days in Stage', 'Applied Date', 'Assigned Interviewers',
];

/** Minimal RFC 4180 parser, independent of the server's writer. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += 1; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const mondayUtc = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
const events = (applicationId) => prisma.timelineEvent.findMany({ where: { applicationId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
const stageOf = async (id) => (await prisma.application.findUnique({ where: { id } })).currentStage;

async function step3Checks({ rec, int1, int2 }) {
  const int3 = await login('interviewer3@busy.in');
  const T = rec.token;

  const newOpening = async (title) =>
    (await api('POST', '/openings', { token: T, body: { title: `${TAG} ${title}`, department: 'Engineering', description: 'verify' } })).body.data;
  const newApp = async (openingId, slug, extra = {}) => {
    const res = await api('POST', '/applications', {
      token: T,
      body: { jobOpeningId: openingId, candidateName: `Verify ${slug}`, candidateEmail: `verify+${slug}@example.com`, source: 'LinkedIn', ...extra },
    });
    if (res.status !== 201) throw new Error(`could not create test app ${slug}: ${JSON.stringify(res.body)}`);
    return res.body.data;
  };
  const move = (id, action, body, token = T) => api('POST', `/applications/${id}/${action}`, { token, body });
  const advanceTimes = async (id, n) => { for (let i = 0; i < n; i += 1) await move(id, 'advance'); };

  const lab = await newOpening('Pipeline Lab');

  // -------------------------------------------------------------------------
  console.log('Pipeline: one step at a time');
  // -------------------------------------------------------------------------
  const A = await newApp(lab.id, 'pipeline');
  const t0 = Date.now();
  const adv1 = await move(A.id, 'advance');
  check('advance APPLIED → SCREENING', adv1.status === 200 && adv1.body.fromStage === 'APPLIED' && adv1.body.toStage === 'SCREENING' && adv1.body.data?.currentStage === 'SCREENING', adv1.body);
  const rowA = await prisma.application.findUnique({ where: { id: A.id } });
  check('advance resets stageEnteredAt to now', Math.abs(rowA.stageEnteredAt.getTime() - t0) < 10000);
  const lastA = (await events(A.id)).at(-1);
  check('advance writes STAGE_CHANGED event with actor', lastA.eventType === 'STAGE_CHANGED' && lastA.fromStage === 'APPLIED' && lastA.toStage === 'SCREENING' && lastA.actorId === rec.user.id);

  const eventsBeforeSkip = (await events(A.id)).length;
  const skip = await move(A.id, 'advance', { toStage: 'OFFER' });
  check('skip SCREENING → OFFER refused with explanation', skip.status === 400 && /one stage at a time/.test(skip.body.error) && /INTERVIEW/.test(skip.body.error), skip.body);
  const skipHired = await move(A.id, 'advance', { toStage: 'HIRED' });
  check('skip SCREENING → HIRED refused', skipHired.status === 400 && /skip/i.test(skipHired.body.error));
  const back = await move(A.id, 'advance', { toStage: 'APPLIED' });
  check('backward move refused with explanation', back.status === 400 && /only moves forward/.test(back.body.error), back.body);
  const toRejected = await move(A.id, 'advance', { toStage: 'REJECTED' });
  check('advance to REJECTED points to reject action', toRejected.status === 400 && /reject/i.test(toRejected.body.error));
  expectStatus('advance to unknown stage', await move(A.id, 'advance', { toStage: 'LIMBO' }), 400);
  check('refused moves changed nothing', (await stageOf(A.id)) === 'SCREENING' && (await events(A.id)).length === eventsBeforeSkip);
  const explicit = await move(A.id, 'advance', { toStage: 'INTERVIEW' });
  check('explicit toStage = next stage is allowed', explicit.status === 200 && explicit.body.toStage === 'INTERVIEW');

  // RBAC: even an assigned interviewer cannot move stages
  await api('POST', `/applications/${A.id}/interviewers`, { token: T, body: { interviewerIds: [int1.user.id] } });
  expectStatus('assigned interviewer cannot advance', await move(A.id, 'advance', undefined, int1.token), 403);
  expectStatus('assigned interviewer cannot reject', await move(A.id, 'reject', undefined, int1.token), 403);
  expectStatus('assigned interviewer cannot reinstate', await move(A.id, 'reinstate', undefined, int1.token), 403);
  expectStatus('advance missing application', await move(MISSING_UUID, 'advance'), 404);
  expectStatus('advance malformed id', await move('nope', 'advance'), 400);

  // -------------------------------------------------------------------------
  console.log('Pipeline: reject + exact reinstatement');
  // -------------------------------------------------------------------------
  const rej = await move(A.id, 'reject', { comment: 'Not strong enough on system design' });
  check('reject from INTERVIEW', rej.status === 200 && rej.body.data?.currentStage === 'REJECTED' && rej.body.data?.previousStage === 'INTERVIEW');
  const rejEvent = (await events(A.id)).at(-1);
  check('REJECTED event with comment', rejEvent.eventType === 'REJECTED' && rejEvent.fromStage === 'INTERVIEW' && rejEvent.toStage === 'REJECTED' && rejEvent.comment === 'Not strong enough on system design');
  const advRejected = await move(A.id, 'advance');
  check('advance a rejected application refused', advRejected.status === 400 && /REJECTED/.test(advRejected.body.error) && /[Rr]einstate/.test(advRejected.body.error));
  const rejTwice = await move(A.id, 'reject');
  check('reject twice refused', rejTwice.status === 400 && /already REJECTED/.test(rejTwice.body.error));

  const rein = await move(A.id, 'reinstate');
  check('reinstate restores the exact stage (INTERVIEW)', rein.status === 200 && rein.body.data?.currentStage === 'INTERVIEW' && rein.body.data?.previousStage === null, rein.body);
  const reinEvent = (await events(A.id)).at(-1);
  check('REINSTATED event REJECTED → INTERVIEW', reinEvent.eventType === 'REINSTATED' && reinEvent.fromStage === 'REJECTED' && reinEvent.toStage === 'INTERVIEW');
  const reinTwice = await move(A.id, 'reinstate');
  check('reinstate a non-rejected application refused', reinTwice.status === 400 && /only REJECTED/.test(reinTwice.body.error));

  await move(A.id, 'advance'); // → OFFER
  await move(A.id, 'reject');
  const reinOffer = await move(A.id, 'reinstate');
  check('reject at OFFER reinstates to OFFER, not APPLIED', reinOffer.body.data?.currentStage === 'OFFER');
  const hire = await move(A.id, 'advance');
  check('advance OFFER → HIRED', hire.status === 200 && hire.body.toStage === 'HIRED');
  const advHired = await move(A.id, 'advance');
  check('advance past HIRED refused', advHired.status === 400 && /HIRED/.test(advHired.body.error));
  expectStatus('reject a hired candidate', await move(A.id, 'reject'), 400);
  expectStatus('reinstate a hired candidate', await move(A.id, 'reinstate'), 400);

  const seq = (await events(A.id)).map((e) => `${e.eventType}:${e.fromStage || '-'}>${e.toStage || '-'}`);
  check('timeline records every legal move and nothing else', JSON.stringify(seq) === JSON.stringify([
    'CREATED:->APPLIED',
    'STAGE_CHANGED:APPLIED>SCREENING',
    'STAGE_CHANGED:SCREENING>INTERVIEW',
    'REJECTED:INTERVIEW>REJECTED',
    'REINSTATED:REJECTED>INTERVIEW',
    'STAGE_CHANGED:INTERVIEW>OFFER',
    'REJECTED:OFFER>REJECTED',
    'REINSTATED:REJECTED>OFFER',
    'STAGE_CHANGED:OFFER>HIRED',
  ]), seq);

  const orphan = await newApp(lab.id, 'orphan');
  await move(orphan.id, 'reject');
  await prisma.application.update({ where: { id: orphan.id }, data: { previousStage: null } });
  const reinOrphan = await move(orphan.id, 'reinstate');
  check('reinstate without previousStage refused', reinOrphan.status === 400 && /unknown/.test(reinOrphan.body.error));

  // Concurrency: five simultaneous "advance to SCREENING" requests → exactly one move.
  const C = await newApp(lab.id, 'race');
  const race = await Promise.all(Array.from({ length: 5 }, () => move(C.id, 'advance', { toStage: 'SCREENING' })));
  const raceEvents = (await events(C.id)).filter((e) => e.eventType === 'STAGE_CHANGED');
  check('concurrent advances: exactly one wins', race.filter((r) => r.status === 200).length === 1 && race.every((r) => [200, 400, 409].includes(r.status)), race.map((r) => r.status));
  check('concurrent advances: one stage change recorded', raceEvents.length === 1 && (await stageOf(C.id)) === 'SCREENING');

  // -------------------------------------------------------------------------
  console.log('Feedback (append-only)');
  // -------------------------------------------------------------------------
  const fb = await api('POST', `/applications/${A.id}/feedback`, { token: int1.token, body: { comment: '  Great system design answers.  ', rating: 4 } });
  check('assigned interviewer leaves feedback', fb.status === 201 && fb.body.data.eventType === 'FEEDBACK' && fb.body.data.actor.id === int1.user.id, fb.body);
  check('rating formatted into comment', fb.body.data?.comment === 'Rating: 4/5\nGreat system design answers.');
  const plainFb = await api('POST', `/applications/${A.id}/feedback`, { token: T, body: { comment: 'Recruiter note: references checked.' } });
  check('recruiter can leave feedback', plainFb.status === 201 && plainFb.body.data?.comment === 'Recruiter note: references checked.');
  expectStatus('unassigned interviewer feedback', await api('POST', `/applications/${A.id}/feedback`, { token: int3.token, body: { comment: 'sneaky' } }), 403);
  expectStatus('feedback without comment', await api('POST', `/applications/${A.id}/feedback`, { token: int1.token, body: {} }), 400);
  expectStatus('feedback with blank comment', await api('POST', `/applications/${A.id}/feedback`, { token: int1.token, body: { comment: '   ' } }), 400);
  for (const rating of [0, 6, 3.5, '4']) {
    expectStatus(`feedback rating ${JSON.stringify(rating)}`, await api('POST', `/applications/${A.id}/feedback`, { token: int1.token, body: { comment: 'x', rating } }), 400);
  }
  expectStatus('feedback on missing application', await api('POST', `/applications/${MISSING_UUID}/feedback`, { token: T, body: { comment: 'x' } }), 404);
  const detailA = await api('GET', `/applications/${A.id}`, { token: int1.token });
  const fbInTimeline = detailA.body.data?.timelineEvents.filter((e) => e.eventType === 'FEEDBACK');
  check('feedback appears in the timeline with actor role', fbInTimeline.length === 2 && fbInTimeline[0].actor.role === 'INTERVIEWER');

  // -------------------------------------------------------------------------
  console.log('Timeline is immutable');
  // -------------------------------------------------------------------------
  const snapshot = JSON.stringify(await events(A.id));
  const evId = fbInTimeline[0].id;
  const attempts = [
    ['PUT', `/applications/${A.id}/timeline/${evId}`],
    ['PATCH', `/applications/${A.id}/timeline/${evId}`],
    ['DELETE', `/applications/${A.id}/timeline/${evId}`],
    ['PUT', `/applications/${A.id}/feedback/${evId}`],
    ['PATCH', `/applications/${A.id}/feedback/${evId}`],
    ['DELETE', `/applications/${A.id}/feedback/${evId}`],
    ['PATCH', `/applications/${A.id}/feedback`],
    ['DELETE', `/applications/${A.id}/feedback`],
    ['PATCH', `/timeline/${evId}`],
    ['DELETE', `/timeline/${evId}`],
  ];
  for (const [method, path] of attempts) {
    const r = await api(method, path, { token: T, body: method === 'DELETE' ? undefined : { comment: 'rewritten' } });
    check(`${method} ${path.replace(A.id, ':id').replace(evId, ':eventId')} → 404`, r.status === 404, r.status);
  }
  const patchWithTimeline = await api('PATCH', `/applications/${A.id}`, { token: T, body: { notes: 'n', timelineEvents: [] } });
  check('PATCH application ignores timelineEvents', patchWithTimeline.status === 200 && (await events(A.id)).length === JSON.parse(snapshot).length);
  check('timeline unchanged after edit/delete attempts', JSON.stringify(await events(A.id)) === snapshot);

  // Static audit: no route can modify the timeline, and no code updates/deletes it.
  const path = require('path');
  const fs = require('fs');
  const routeDir = path.join(__dirname, '../src/routes');
  const routes = [];
  for (const file of fs.readdirSync(routeDir)) {
    const router = require(path.join(routeDir, file));
    for (const layer of router.stack) {
      if (layer.route) Object.keys(layer.route.methods).forEach((m) => routes.push(`${m.toUpperCase()} ${file}:${layer.route.path}`));
    }
  }
  const mutating = routes.filter((r) => /timeline|feedback/i.test(r) && !r.startsWith('POST') && !r.startsWith('GET'));
  check('route audit: no PUT/PATCH/DELETE for timeline or feedback', mutating.length === 0, mutating);
  check('route audit: feedback is POST-only', routes.filter((r) => /feedback/.test(r)).every((r) => r.startsWith('POST')));
  const srcFiles = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : srcFiles.push(path.join(dir, d.name))));
  walk(path.join(__dirname, '../src'));
  const offenders = srcFiles.filter((f) => /timelineEvent\s*\.\s*(update|updateMany|upsert|delete|deleteMany)\b/.test(fs.readFileSync(f, 'utf8')));
  check('source audit: no code updates or deletes timeline events', offenders.length === 0, offenders);

  // -------------------------------------------------------------------------
  console.log('Bulk actions (partial success)');
  // -------------------------------------------------------------------------
  const B1 = await newApp(lab.id, 'bulk1');
  const B2 = await newApp(lab.id, 'bulk2');
  await advanceTimes(B2.id, 3); // OFFER
  const B3 = await newApp(lab.id, 'bulk3');
  await advanceTimes(B3.id, 1);
  await move(B3.id, 'reject'); // REJECTED from SCREENING
  const B4 = await newApp(lab.id, 'bulk4');
  await advanceTimes(B4.id, 4); // HIRED

  const bulkAdv = await api('POST', '/applications/bulk', {
    token: T,
    body: { action: 'ADVANCE', applicationIds: [B1.id, B2.id, B3.id, B4.id, MISSING_UUID, 'not-a-uuid', B1.id] },
  });
  const okIds = bulkAdv.body.succeeded?.map((s) => s.id) || [];
  const failById = Object.fromEntries((bulkAdv.body.failed || []).map((f) => [f.id, f]));
  check('bulk advance responds 200 with a per-candidate report', bulkAdv.status === 200 && Array.isArray(bulkAdv.body.succeeded) && Array.isArray(bulkAdv.body.failed), bulkAdv.body);
  check('bulk advance: eligible candidates succeed', okIds.length === 2 && okIds.includes(B1.id) && okIds.includes(B2.id), bulkAdv.body.succeeded);
  check('bulk advance: success entries carry from/to stage and name', bulkAdv.body.succeeded?.every((s) => s.candidateName && s.fromStage && s.toStage) &&
    bulkAdv.body.succeeded?.find((s) => s.id === B2.id)?.toStage === 'HIRED');
  check('bulk advance: rejected candidate refused with reason', failById[B3.id]?.currentStage === 'REJECTED' && /REJECTED/.test(failById[B3.id].reason) && failById[B3.id].candidateName === 'Verify bulk3');
  check('bulk advance: hired candidate refused with reason', failById[B4.id]?.currentStage === 'HIRED' && /HIRED/.test(failById[B4.id].reason));
  check('bulk advance: unknown and malformed ids reported, not fatal', /not found/i.test(failById[MISSING_UUID]?.reason) && /valid/i.test(failById['not-a-uuid']?.reason));
  check('bulk advance: duplicate id processed once', okIds.length + bulkAdv.body.failed?.length === 6 && (await events(B1.id)).filter((e) => e.eventType === 'STAGE_CHANGED').length === 1);
  check('bulk advance: database matches report', (await stageOf(B1.id)) === 'SCREENING' && (await stageOf(B2.id)) === 'HIRED' && (await stageOf(B3.id)) === 'REJECTED' && (await stageOf(B4.id)) === 'HIRED');

  const bulkRej = await api('POST', '/applications/bulk', { token: T, body: { action: 'REJECT', applicationIds: [B1.id, B3.id, B4.id], comment: 'Role filled' } });
  check('bulk reject: active candidate rejected', bulkRej.status === 200 && bulkRej.body.succeeded?.length === 1 && bulkRej.body.succeeded?.[0]?.id === B1.id && bulkRej.body.succeeded?.[0]?.fromStage === 'SCREENING');
  check('bulk reject: already-rejected and hired refused', bulkRej.body.failed?.length === 2 && bulkRej.body.failed?.every((f) => [B3.id, B4.id].includes(f.id) && f.reason));
  const b1Row = await prisma.application.findUnique({ where: { id: B1.id } });
  const b1Rej = (await events(B1.id)).at(-1);
  check('bulk reject: previousStage kept and comment logged', b1Row.previousStage === 'SCREENING' && b1Rej.eventType === 'REJECTED' && b1Rej.comment === 'Role filled');

  expectStatus('bulk invalid action', await api('POST', '/applications/bulk', { token: T, body: { action: 'HIRE', applicationIds: [B1.id] } }), 400);
  expectStatus('bulk REINSTATE not offered', await api('POST', '/applications/bulk', { token: T, body: { action: 'REINSTATE', applicationIds: [B1.id] } }), 400);
  expectStatus('bulk empty list', await api('POST', '/applications/bulk', { token: T, body: { action: 'ADVANCE', applicationIds: [] } }), 400);
  expectStatus('bulk non-array', await api('POST', '/applications/bulk', { token: T, body: { action: 'ADVANCE', applicationIds: B1.id } }), 400);
  expectStatus('bulk too many', await api('POST', '/applications/bulk', { token: T, body: { action: 'ADVANCE', applicationIds: Array.from({ length: 201 }, () => MISSING_UUID) } }), 400);
  expectStatus('interviewer bulk', await api('POST', '/applications/bulk', { token: int1.token, body: { action: 'ADVANCE', applicationIds: [B1.id] } }), 403);

  // -------------------------------------------------------------------------
  console.log('CSV export');
  // -------------------------------------------------------------------------
  const E1 = await newApp(lab.id, 'csv1', { candidateName: 'Smith, "JJ" Jr.', source: 'Job fair, Delhi' });
  await api('POST', `/applications/${E1.id}/interviewers`, { token: T, body: { interviewerIds: [int1.user.id, int2.user.id] } });
  const E2 = await newApp(lab.id, 'csv2', { candidateName: '=HYPERLINK("http://evil")' });
  const closedOp = await newOpening('Closed Role');
  const E3 = await newApp(closedOp.id, 'csv3');
  await api('PATCH', `/openings/${closedOp.id}`, { token: T, body: { status: 'CLOSED' } });

  const res = await fetch(`${BASE_URL}/api/applications/export/csv`, { headers: { Authorization: `Bearer ${T}` } });
  const raw = await res.text();
  check('CSV 200 with text/csv', res.status === 200 && res.headers.get('content-type').startsWith('text/csv'), res.headers.get('content-type'));
  check('CSV attachment filename', res.headers.get('content-disposition') === 'attachment; filename="pipeline-snapshot.csv"', res.headers.get('content-disposition'));
  expectStatus('interviewer CSV export', await api('GET', '/applications/export/csv', { token: int1.token }), 403);

  const rows = parseCsv(raw.replace(/^﻿/, ''));
  const [header, ...data] = rows;
  check('CSV header columns exact', JSON.stringify(header) === JSON.stringify(CSV_COLUMNS), header);
  check('CSV every row has 10 fields', data.every((r) => r.length === 10));
  const expectedCount = await prisma.application.count({ where: { currentStage: { in: ACTIVE }, jobOpening: { isArchived: false, status: 'OPEN' } } });
  check('CSV row count = active apps in open, non-archived openings', data.length === expectedCount, { csv: data.length, db: expectedCount });
  check('CSV excludes HIRED/REJECTED', data.every((r) => ACTIVE.includes(r[5])));
  const archivedTitles = (await prisma.jobOpening.findMany({ where: { isArchived: true } })).map((o) => o.title);
  check('CSV excludes archived openings', data.every((r) => !archivedTitles.includes(r[3])));
  check('CSV excludes closed openings', !data.some((r) => r[0] === E3.id));
  check('CSV excludes hired test candidate', !data.some((r) => r[0] === B4.id || r[0] === B2.id));

  const e1Row = data.find((r) => r[0] === E1.id);
  check('CSV escapes commas and quotes (round-trip)', e1Row && e1Row[1] === 'Smith, "JJ" Jr.' && e1Row[6] === 'Job fair, Delhi', e1Row);
  check('CSV raw text uses doubled quotes', raw.includes('"Smith, ""JJ"" Jr."'));
  check('CSV lists interviewers joined by "; "', e1Row && e1Row[9] === `${int1.user.name}; ${int2.user.name}`, e1Row && e1Row[9]);
  check('CSV days in stage and applied date', e1Row && e1Row[7] === '0' && /^\d{4}-\d{2}-\d{2}$/.test(e1Row[8]));
  const e2Row = data.find((r) => r[0] === E2.id);
  check('CSV neutralises formula injection', e2Row && e2Row[1] === `'=HYPERLINK("http://evil")`, e2Row && e2Row[1]);
  const meera = data.find((r) => r[1] === 'Meera Pillai');
  check('CSV seeded row has correct stage and days', meera && meera[5] === 'INTERVIEW' && Number(meera[7]) >= 14);

  // -------------------------------------------------------------------------
  console.log('Dashboard');
  // -------------------------------------------------------------------------
  expectStatus('anonymous dashboard', await api('GET', '/dashboard'), 401);

  async function expectedDashboard(userId) {
    const now = new Date();
    const all = await prisma.application.findMany({ include: { jobOpening: true, interviewers: true } });
    const scoped = all.filter((a) => !a.jobOpening.isArchived && (!userId || a.interviewers.some((i) => i.interviewerId === userId)));
    const openings = await prisma.jobOpening.findMany({ where: { isArchived: false } });
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const firstWeek = new Date(mondayUtc(now).getTime() - 11 * 7 * DAY);
    const weeks = Array.from({ length: 12 }, (_, i) => new Date(firstWeek.getTime() + i * 7 * DAY).toISOString().slice(0, 10));
    const trend = Object.fromEntries(weeks.map((w) => [w, 0]));
    scoped.forEach((a) => {
      const w = mondayUtc(a.createdAt).toISOString().slice(0, 10);
      if (w in trend) trend[w] += 1;
    });
    const openingIds = userId ? new Set(scoped.map((a) => a.jobOpeningId)) : new Set(openings.map((o) => o.id));
    return {
      metrics: {
        openPositions: openings.filter((o) => o.status === 'OPEN' && openingIds.has(o.id)).length,
        activeApplications: scoped.filter((a) => ACTIVE.includes(a.currentStage)).length,
        interviewsThisWeek: scoped.filter((a) => a.currentStage === 'INTERVIEW' && a.stageEnteredAt >= new Date(now - 7 * DAY)).length,
        hiresThisMonth: scoped.filter((a) => a.currentStage === 'HIRED' && a.stageEnteredAt >= monthStart).length,
      },
      byStage: Object.fromEntries(STAGE_ORDER.map((s) => [s, scoped.filter((a) => a.currentStage === s).length])),
      byOpening: Object.fromEntries([...openingIds].map((id) => [id, scoped.filter((a) => a.jobOpeningId === id).length])),
      weeks,
      trend,
    };
  }

  for (const [label, who, userId] of [['recruiter', rec, null], ['interviewer1', int1, int1.user.id]]) {
    const dash = await api('GET', '/dashboard', { token: who.token });
    const exp = await expectedDashboard(userId);
    const d = dash.body;
    check(`${label} dashboard 200 + scope`, dash.status === 200 && d.scope === (userId ? 'ASSIGNED' : 'ALL'));
    for (const key of Object.keys(exp.metrics)) {
      check(`${label} ${key} = ${exp.metrics[key]}`, d.metrics[key] === exp.metrics[key], { api: d.metrics[key], expected: exp.metrics[key] });
    }
    check(`${label} byStage has all six stages with correct counts`, JSON.stringify(d.byStage) === JSON.stringify(exp.byStage), { api: d.byStage, expected: exp.byStage });
    const apiByOpening = Object.fromEntries(d.byOpening.map((o) => [o.jobOpeningId, o.count]));
    check(`${label} byOpening matches`, JSON.stringify(Object.entries(apiByOpening).sort()) === JSON.stringify(Object.entries(exp.byOpening).sort()), { api: apiByOpening, expected: exp.byOpening });
    check(`${label} byOpening rows have title and department`, d.byOpening.every((o) => o.title && o.department));
    check(`${label} weeklyTrend has 12 continuous Monday weeks ending this week`,
      d.weeklyTrend.length === 12 &&
      d.weeklyTrend.every((w, i) => new Date(w.weekStart).getUTCDay() === 1 && (i === 0 || new Date(w.weekStart) - new Date(d.weeklyTrend[i - 1].weekStart) === 7 * DAY)) &&
      d.weeklyTrend.at(-1).weekStart === mondayUtc(new Date()).toISOString().slice(0, 10), d.weeklyTrend);
    check(`${label} weeklyTrend counts (zero-filled)`, d.weeklyTrend.every((w) => w.count === exp.trend[w.weekStart]), { api: d.weeklyTrend, expected: exp.trend });
  }
  const recDash = (await api('GET', '/dashboard', { token: T })).body;
  check('weekly trend has real data in most weeks', recDash.weeklyTrend.filter((w) => w.count > 0).length >= 8);

  // -------------------------------------------------------------------------
  console.log('Stalled alerts');
  // -------------------------------------------------------------------------
  expectStatus('interviewer alerts', await api('GET', '/alerts', { token: int1.token }), 403);
  expectStatus('anonymous alerts', await api('GET', '/alerts'), 401);

  async function expectedAlertIds() {
    const now = Date.now();
    const apps = await prisma.application.findMany({ include: { jobOpening: true, alertDismissals: true } });
    return apps
      .filter((a) => ACTIVE.includes(a.currentStage) && !a.jobOpening.isArchived && now - a.stageEnteredAt > 10 * DAY &&
        !a.alertDismissals.some((d) => d.dismissedStage === a.currentStage && d.dismissedAt >= a.stageEnteredAt))
      .map((a) => a.id)
      .sort();
  }
  const getAlerts = async () => (await api('GET', '/alerts', { token: T })).body;
  const alertIds = (body) => body.alerts.map((a) => a.applicationId);

  let alerts = await getAlerts();
  check('alerts count matches list', alerts.count === alerts.alerts.length);
  check('alerts match independent calculation', JSON.stringify([...alertIds(alerts)].sort()) === JSON.stringify(await expectedAlertIds()), alertIds(alerts));
  check('seed has at least 4 stalled alerts', alerts.count >= 4);
  check('alerts carry candidate, opening, stage, daysStalled > 10', alerts.alerts.every((a) => a.candidateName && a.jobOpening?.title && ACTIVE.includes(a.currentStage) && a.daysStalled > 10));
  check('seeded dismissal for an earlier stage does not hide the new stall', alerts.alerts.some((a) => a.candidateName === 'Siddharth Joshi' && a.currentStage === 'OFFER'));

  const alertLab = await newOpening('Alert Lab');
  const F = await newApp(alertLab.id, 'stall');
  await move(F.id, 'advance'); // SCREENING
  const notStalled = await api('POST', `/alerts/${F.id}/dismiss`, { token: T });
  check('cannot dismiss a fresh application', notStalled.status === 400 && /not been in SCREENING/.test(notStalled.body.error));
  const setEntered = (days) => prisma.application.update({ where: { id: F.id }, data: { stageEnteredAt: new Date(Date.now() - days * DAY) } });

  await setEntered(9.5);
  check('9.5 days in stage: not stalled', !alertIds(await getAlerts()).includes(F.id));
  await setEntered(12);
  const before = (await getAlerts()).count;
  alerts = await getAlerts();
  const fAlert = alerts.alerts.find((a) => a.applicationId === F.id);
  check('12 days in stage: alert appears', fAlert && fAlert.currentStage === 'SCREENING' && fAlert.daysStalled === 12, fAlert);

  const dis = await api('POST', `/alerts/${F.id}/dismiss`, { token: T });
  check('dismiss alert', dis.status === 200 && dis.body.data?.dismissedStage === 'SCREENING' && dis.body.data.dismissedById === rec.user.id);
  alerts = await getAlerts();
  check('dismissed alert disappears and badge count drops', !alertIds(alerts).includes(F.id) && alerts.count === before - 1);
  const dis2 = await api('POST', `/alerts/${F.id}/dismiss`, { token: T });
  check('dismiss is idempotent', dis2.status === 200 && (await prisma.alertDismissal.count({ where: { applicationId: F.id } })) === 1);

  await move(F.id, 'advance'); // INTERVIEW: fresh stage
  check('after advancing: not stalled yet', !alertIds(await getAlerts()).includes(F.id));
  await setEntered(11);
  alerts = await getAlerts();
  check('stalls again in the new stage: alert returns', alerts.alerts.some((a) => a.applicationId === F.id && a.currentStage === 'INTERVIEW'));
  check('alerts still match independent calculation', JSON.stringify([...alertIds(alerts)].sort()) === JSON.stringify(await expectedAlertIds()));

  // Re-entering the same stage via reject → reinstate also re-arms the alert.
  await api('POST', `/alerts/${F.id}/dismiss`, { token: T }); // dismiss INTERVIEW stall
  await move(F.id, 'reject');
  check('rejected application leaves alerts', !alertIds(await getAlerts()).includes(F.id));
  expectStatus('cannot dismiss a rejected application', await api('POST', `/alerts/${F.id}/dismiss`, { token: T }), 400);
  await move(F.id, 'reinstate'); // back to INTERVIEW
  // Simulate: dismissed 15 days ago, reinstated 11 days ago, stalled since.
  await prisma.alertDismissal.update({ where: { applicationId_dismissedStage: { applicationId: F.id, dismissedStage: 'INTERVIEW' } }, data: { dismissedAt: new Date(Date.now() - 15 * DAY) } });
  await setEntered(11);
  check('old dismissal does not silence a stall after reinstatement', alertIds(await getAlerts()).includes(F.id));

  await api('PATCH', `/openings/${alertLab.id}/archive`, { token: T });
  check('archived opening: alert hidden', !alertIds(await getAlerts()).includes(F.id));
  await api('PATCH', `/openings/${alertLab.id}/restore`, { token: T });
  check('restored opening: alert back', alertIds(await getAlerts()).includes(F.id));

  expectStatus('dismiss missing application', await api('POST', `/alerts/${MISSING_UUID}/dismiss`, { token: T }), 404);
  expectStatus('dismiss malformed id', await api('POST', '/alerts/xyz/dismiss', { token: T }), 400);
  expectStatus('interviewer dismiss', await api('POST', `/alerts/${F.id}/dismiss`, { token: int1.token }), 403);
}

main()
  .catch((err) => {
    failures.push(`crashed: ${err.message}`);
    console.error(err);
  })
  .finally(async () => {
    await cleanup().catch((e) => console.error('cleanup failed:', e.message));
    await prisma.$disconnect();
    console.log(`\n${passed} passed, ${failures.length} failed`);
    if (failures.length) {
      console.log(failures.map((f) => `  - ${f}`).join('\n'));
      process.exitCode = 1;
    }
  });
