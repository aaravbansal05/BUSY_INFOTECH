# AI prompts

The prompts you actually used, in the order you used them, grouped by what you were trying to achieve. For each significant one: what you asked, what you got back, and what you had to correct.

Include at least one prompt that produced something wrong, and what you did about it.

If you did not use AI at all, say so here, and describe your process instead.

## 1. Scaffolding the Express Backend, Prisma Schema & Database Seed

### Prompt
> Read README.md in this repository first so you know all 10 requirements and documentation rules, but do NOT modify README.md or any files in docs/ yet.
>
> Right now, complete ONLY Step 1: set up the `/server` backend skeleton, PostgreSQL database schema via Prisma (pin prisma and @prisma/client to v6), and a realistic seed script. Do NOT build any business API routes or frontend UI yet.
>
> 1. Initialize `/server/package.json` with dependencies: `express`, `cors`, `dotenv`, `bcryptjs`, `jsonwebtoken`, `@prisma/client` (^6.5.0), and devDependency `prisma` (^6.5.0). Configure `"prisma": { "seed": "node prisma/seed.js" }`.
> 2. Create `/server/.env.example` (do NOT touch my existing `/server/.env`).
> 3. Create `/server/prisma/schema.prisma` with PostgreSQL datasource (`url = env("DATABASE_URL")`, `directUrl = env("DIRECT_URL")`) and these exact models:
>    - `User`, `JobOpening`, `Application` (with `previousStage` and `stageEnteredAt`), `ApplicationInterviewer` (composite PK), `TimelineEvent` (append-only), and `AlertDismissal` (unique on `[applicationId, dismissedStage]`).
> 4. Create `/server/src/index.js` with Express running on `process.env.PORT || 5001` and a `GET /api/health` route that verifies the Prisma DB connection.
> 5. Create `/server/prisma/seed.js` (idempotent) that seeds 2 recruiters, 3 interviewers, 4 job openings (3 open, 1 archived), and 25 applications across the last 12 weeks including stalled candidates (>10 days in stage) and rejected candidates with valid `previousStage` values.

### What i got
- Express server skeleton, Prisma v6 schema (`schema.prisma`), initial migration (`init`), `/api/health` endpoint, and an idempotent seed script (`seed.js`) with 25 candidates, 94 timeline events, 20 panel assignments, a reinstated candidate example, and a re-triggered alert dismissal example.

### What i corrected
- **Supabase Transaction Pooler (`pgbouncer=true`):** When running the seed script twice to verify idempotency, Prisma threw a prepared-statement error on Supabase's port `6543` transaction pooler because `DATABASE_URL` was missing `?pgbouncer=true`. I updated `DATABASE_URL` in `/server/.env` to include `?pgbouncer=true` and removed the placeholder brackets around the password.
- **Additional Indexes:** Reviewed the generated `schema.prisma` and kept two extra indexes Claude suggested—on `ApplicationInterviewer(interviewerId)` (for fast interviewer dashboard lookups) and `TimelineEvent(applicationId, createdAt)` (for chronological audit queries)—so core queries avoid full-table scans.


## 2. Backend Authentication, RBAC, Job Openings & Applications API

### Prompt
> Now complete Step 2: build the backend authentication, Role-Based Access Control (RBAC), Job Openings API, and Applications + Interview Panel APIs inside `/server` (covering Goals 1, 2, 3, 5, and 6 from README.md). Do NOT build the pipeline stage transitions, bulk actions, dashboard, or frontend yet.
>
> Requirements to enforce strictly on the server:
> 1. Authentication (`/api/auth`): `POST /api/auth/login` with bcryptjs + JWT, `GET /api/auth/me`, `requireAuth` middleware, and `requireRole('RECRUITER')` guard.
> 2. Job Openings (`/api/openings`): Recruiter-only CRUD plus `PATCH /api/openings/:id/archive` and `PATCH /api/openings/:id/restore` without deleting applications, plus `?includeArchived=true`.
> 3. Applications & Panel (`/api/applications`, `/api/users/interviewers`): Server-side RBAC filtering so interviewers only see assigned applications (`403` on unassigned `GET /:id`), server-side search/filter/sort/pagination (`{ data, total, page, totalPages }`), transactional `POST /api/applications` with initial `CREATED` timeline event, `PATCH` blocking stage changes, and strict `INTERVIEWER` role validation when assigning panel members.
> 4. Run an automated verification script against the server and database to verify all rules.

### What i got
- Modular backend structure (`middleware/auth.js`, `lib/validate.js`, `lib/http.js`, `routes/auth.js`, `routes/openings.js`, `routes/applications.js`) plus a 101-check integration test suite (`verify-api.js`) covering RBAC, pagination, and panel validation.

### What i corrected
- **Stage Sort Order & Pagination Tie-Breaker:** Standard alphabetical sorting on `currentStage` would put `Hired` before `Interview` and `Screening`. I verified that sorting maps stages to their actual pipeline progression order (`Applied` -> `Screening` -> `Interview` -> `Offer` -> `Hired` -> `Rejected`) with a secondary sort on `id` so rows never repeat or vanish across paginated requests.
- **Archived Applications Visibility:** Confirmed that `GET /api/applications` excludes applications belonging to archived job openings by default unless `?includeArchived=true` or a specific `jobOpeningId` filter is passed, keeping default views clean per Goal 2.


## 3. Pipeline State Machine, Bulk Actions, CSV Export, Dashboard & Stalled Alerts

### Prompt
> Now complete Step 3: build the remaining backend business logic inside `/server` covering Goals 4, 7, 8, 9, and 10 from README.md, using clean separation of concerns (extract dedicated service modules under `/server/src/services/` so routes stay thin and readable) and strict ACID transactions. Do NOT build the frontend yet.
>
> Implement:
> 1. Pipeline State Machine (`pipelineService.js`): strict one-step linear progression (`APPLIED -> SCREENING -> INTERVIEW -> OFFER -> HIRED`), `400` with clear explanation on illegal skips, `reject` from any active stage saving `previousStage`, and `reinstate` restoring exact `previousStage`.
> 2. Immutable Feedback (`feedbackService.js`): `POST /api/applications/:id/feedback` appending `FEEDBACK` events to `TimelineEvent` with zero `PUT`/`PATCH`/`DELETE` endpoints anywhere.
> 3. Bulk Actions & CSV Export (`bulkService.js`, `exportService.js`): per-candidate partial-success reporting (`{ succeeded, failed }`) and properly escaped CSV export of active applications in open openings.
> 4. Dashboard Aggregations (`dashboardService.js`): headline metrics, breakdowns by opening and stage, and 12-week continuous application trend.
> 5. Stalled Alerts (`alertService.js`): >10 days in active stage, nav badge count, dismissible per stage, and automatic re-trigger on advancing and stalling in a new stage.
> 6. Extend `verify-api.js` to verify every rule end-to-end against Supabase.

### What you got
- Modular service layer (`pipelineService`, `bulkService`, `feedbackService`, `exportService`, `dashboardService`, `alertService`, `accessService`), optimistic concurrency protection (`409 Conflict` on simultaneous stage updates), RFC 4180 + formula-injection-safe CSV export, and 238 passing integration checks.

### What you corrected
- **Reinstated Candidate Alert Dismissal Bug:** Checking only `(applicationId, dismissedStage)` would permanently silence a candidate if their alert was dismissed in `Interview`, they were later rejected, and then reinstated back into `Interview` where they stalled again. Changed dismissal matching to require `dismissedAt >= application.stageEnteredAt` so every fresh entry into a stage can trigger a new alert if it stalls.
- **CSV Formula Injection & UTF-8 BOM:** Added `'` prefixing for cell values starting with `=`, `+`, `-`, or `@` (preventing spreadsheet formula injection from candidate names/notes) and a UTF-8 BOM so Excel renders Indian names cleanly.


## 4. Building & End-to-End Testing the React + Tailwind Frontend

### Prompt
> Now complete Step 4: build the complete React + Vite + Tailwind CSS frontend inside `/client` that connects to our `/server` API (default `http://localhost:5001/api`, configurable via `VITE_API_URL`) and covers all 10 goals from README.md cleanly and intuitively.
>
> Architecture & Code Quality Rules for `/client`:
> - Clean modular structure: `/client/src/api/` (centralized client with JWT interceptor), `/client/src/context/AuthContext.jsx`, `/client/src/components/`, and `/client/src/pages/`.
> - Build Login (with one-click demo login buttons), Global Navigation with live stalled-alert count badge, Dashboard (4 KPIs, breakdowns by stage & opening, 12-week bar chart), Master Candidates List (server-side debounced search, filters, sort, pagination, bulk actions with per-candidate success/failure modal, CSV export), Candidate Detail & Immutable Timeline (advance, illegal move test, reject, reinstate to exact previous stage, interview panel assignment, append-only feedback), Job Openings (create, edit, close/reopen, archive/restore, show archived toggle), and Stalled Alerts page.
> - Verify `npm run build` compiles with zero errors and test every flow in the browser against the running backend.

### What you got
- Complete modular React + Vite + Tailwind CSS frontend under `/client` (`src/api/`, `src/context/`, `src/components/`, `src/pages/`) plus a `GET /api/applications/meta/sources` helper endpoint for dynamic source filtering, passing `npm run build` with zero errors and 240/240 backend checks.

### What you corrected
- **CORS `Content-Disposition` Header for CSV Download:** During live browser testing, the CSV export downloaded fine, but JavaScript could not read the server's `pipeline-snapshot.csv` filename across origins because `Content-Disposition` wasn't exposed in CORS headers. Updated Express CORS config in `/server/src/app.js` with `exposedHeaders: ['Content-Disposition']`.
- **Modal Input Focus Stealing:** The reusable `Modal` component initially ran its auto-focus effect whenever the `onClose` prop reference changed on parent re-renders, jumping focus back to the first input on every keystroke. Fixed the effect dependencies so focus is only set once when the modal opens.
- **Tailwind Class Override & Mobile Table Layout:** Fixed base `w-full` overriding `w-auto` on filter dropdowns in `Field.jsx`, and adjusted `ApplicationsTable.jsx` on small viewports so the candidate's stage badge stays visible without horizontal scrolling.
