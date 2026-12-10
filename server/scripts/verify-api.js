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
  check('PATCH candidate details', patched.status === 200 && patched.body.data.notes === 'updated' && patched.body.data.source === 'Referral' && patched.body.data.currentStage === 'APPLIED');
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

  // -------------------------------------------------------------------------
  console.log('Application detail + timeline');
  // -------------------------------------------------------------------------
  const harsh = await prisma.application.findFirst({ where: { candidateName: 'Harsh Patel' } });
  const detail = await api('GET', `/applications/${harsh.id}`, { token: rec.token });
  const tl = detail.body.data.timelineEvents;
  check('detail includes timeline', detail.status === 200 && tl.length === (await prisma.timelineEvent.count({ where: { applicationId: harsh.id } })));
  check('timeline is chronological', isSorted(tl.map((e) => e.createdAt), (x, y) => new Date(x) - new Date(y)));
  check('timeline events include actor name and role', tl.every((e) => e.actor?.name && e.actor?.role));
  check('timeline shows rejection and reinstatement', tl.some((e) => e.eventType === 'REJECTED') && tl.some((e) => e.eventType === 'REINSTATED'));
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
