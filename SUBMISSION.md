# Submission

## Links

- **GitHub repository:** https://github.com/aaravbansal05/BUSY_INFOTECH
- **Live application:** https://busy-infotech-sage.vercel.app

## Notes for the reviewer

- **Cold start on first request:** The backend API (`https://busy-hiring-pipeline-api.onrender.com`) runs on Render's free tier, so the first request after idle periods can take ~30–45 seconds to spin up. Once awake, responses are fast.
- **One-click demo sign-in:** The login screen includes one-click demo login buttons for both Recruiter and Interviewer accounts alongside standard email/password sign-in.
- **Automated integration suite:** The repository includes a 240-assertion end-to-end API verification suite (`cd server && npm run verify`) that exercises RBAC boundaries, stage-transition invariants, concurrency guards, bulk partial failures, and alert re-triggering against PostgreSQL and cleans up after itself.

## Demo credentials

| Role | Email | Password |
|------|-------|----------|
| Recruiter (`RECRUITER`) | `recruiter@busy.in` | `Password123!` |
| Recruiter 2 (`RECRUITER`) | `recruiter2@busy.in` | `Password123!` |
| Interviewer 1 (`INTERVIEWER`) | `interviewer1@busy.in` | `Password123!` |
| Interviewer 2 (`INTERVIEWER`) | `interviewer2@busy.in` | `Password123!` |
| Interviewer 3 (`INTERVIEWER`) | `interviewer3@busy.in` | `Password123!` |

## Stack

| Layer | What you used | Why |
|-------|---------------|-----|
| Frontend | React 18, Vite, Tailwind CSS | Fast component-based SPA with clean utility styling, debounced server-side search/filter state, and responsive layouts without heavy UI-library bloat. |
| Backend | Node.js, Express, JWT (`jsonwebtoken`), `bcryptjs` | Lightweight REST API cleanly separated into thin routes, RBAC middleware, and isolated domain services (`pipelineService`, `bulkService`, `dashboardService`, `alertService`, `exportService`). |
| Database | PostgreSQL (Supabase) + Prisma ORM v6 | Enforces relational foreign keys, composite primary keys (`ApplicationInterviewer`), enum constraints, and multi-table ACID transactions for stage transitions + audit logging. |
| Hosting | Vercel (Frontend) + Render (Backend) + Supabase (DB) | Zero-cost HTTPS hosting with automatic Git-push deploys, SPA routing rewrites (`client/vercel.json`), and managed PostgreSQL connection pooling (`pgbouncer=true`). |

## Goal checklist

| # | Goal | Status | Notes |
|---|------|--------|-------|
| 1 | Sign-in & Role-Based Access Control (Recruiter vs Interviewer) | Done | JWT auth (`POST /api/auth/login`), server-enforced `requireRole('RECRUITER')` (`403` on unauthorized routes), and row-level filtering so interviewers only see assigned candidates. |
| 2 | Job Openings CRUD, Close/Reopen & Non-Destructive Archiving | Done | Create, edit, close/reopen, archive, and restore openings (`isArchived` soft-flag preserves all applications; `?includeArchived=true` toggle on Openings view). |
| 3 | Candidate Applications & Interview Panel Assignment | Done | Transactional candidate creation (`CREATED` timeline event), detail editing (blocking stage overrides), and strict `INTERVIEWER`-role validation on panel assignment. |
| 4 | Pipeline Stage Progression, Rejection & Reinstatement | Done | Linear one-step state machine (`Applied -> Screening -> Interview -> Offer -> Hired`), `400` on illegal skips, `previousStage` capture on `Rejected`, and exact `previousStage` restoration on `Reinstate`. |
| 5 | Master Candidates View & Candidate Detail Drawer/Page | Done | Full candidate detail view with stage actions, panel management, and chronological read-only activity feed. |
| 6 | Server-Side Search, Filtering, Sorting & Pagination | Done | Case-insensitive search on name/email, filters by opening/stage/source, pipeline-order stage sorting with `id` tie-breaker, and `"Showing X–Y of N matches"` pagination. |
| 7 | Bulk Stage Actions & CSV Snapshot Export | Done | Per-candidate isolated transactions returning `{ succeeded, failed }` with exact refusal reasons, plus RFC 4180 + formula-injection-safe CSV export (`pipeline-snapshot.csv`). |
| 8 | Recruiting Dashboard & 12-Week Application Trend | Done | 4 headline KPIs, stage and opening breakdowns, continuous 12-week bar chart with tooltips, and interviewer-scoped metrics when signed in as an interviewer. |
| 9 | Immutable Audit Timeline & Interviewer Feedback | Done | Append-only `TimelineEvent` table recording every creation, stage move, rejection, reinstatement, and feedback comment with zero `PUT`/`PATCH`/`DELETE` routes. |
| 10 | Stalled-Application Alerts (>10 Days) & Stage-Scoped Dismissal | Done | Live nav badge count, triage queue of active candidates >10 days in stage, and timestamp-scoped dismissals (`dismissedAt >= stageEnteredAt`) that re-trigger if the candidate stalls in a later stage. |

## How much time did you actually spend?

Approximately **7.5 hours** total across one focused build cycle (broken into five sequential milestones):
- **~1 hr:** Reviewing requirements, designing the relational schema, configuring Supabase's PgBouncer pooler (`?pgbouncer=true`), and writing the idempotent 12-week seed script.
- **~3 hrs:** Building the backend REST APIs, refactoring into domain services (`pipelineService`, `bulkService`, `feedbackService`, `exportService`, `dashboardService`, `alertService`), adding optimistic concurrency guards, and writing/running the 240-assertion automated verification suite (`npm run verify`) with mutation checks.
- **~2.5 hrs:** Building the React + Vite + Tailwind frontend and running end-to-end browser QA across both Recruiter and Interviewer roles.
- **~1 hr:** Deploying to Render and Vercel, smoke-testing the live production URLs, re-seeding the clean demo state, and completing the `docs/` engineering records and `SUBMISSION.md`.

## What would you do next, with another 12 hours?

1. **PostgreSQL Trigger for Engine-Level Timeline Immutability:** Add a `BEFORE UPDATE OR DELETE` database trigger on `TimelineEvent` so audit records are immutable at the PostgreSQL layer as well as the Express API layer.
2. **Recruiter Admin User Management & Password Reset:** Build an internal team management screen allowing recruiters to invite new interviewers, deactivate accounts, and rotate passwords without database seeds.
3. **Structured Interview Rubrics & Resume Attachments:** Support competency scorecards alongside free-text feedback comments and direct PDF resume uploads via Supabase Storage.
4. **PostgreSQL `pg_trgm` Search Indexes & Auth Caching:** Add trigram GIN indexes on `(candidateName, candidateEmail)` for fast `ILIKE` search at scale and a short-TTL user cache in `requireAuth` to eliminate redundant database round trips.

## What are you least happy with in this codebase, and why?

1. **Per-request `User` lookup latency over remote DB connections:** In `middleware/auth.js`, `requireAuth` reloads the `User` row from PostgreSQL on every request so deactivated users or role changes take effect immediately. Over a remote connection to Supabase (~230 ms per round trip), that adds ~230 ms to every API call. A short-lived (30-second) in-memory cache keyed by `userId` would keep revocation near-instant while cutting API latency significantly.
2. **In-memory CSV string assembly in `exportService.js`:** `GET /api/applications/export/csv` currently fetches all matching active applications into memory before formatting the CSV response. While completely fine for hundreds of candidates, streaming rows via cursor pagination would scale much better for tens of thousands of records.