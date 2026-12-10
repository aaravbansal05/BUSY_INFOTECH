# Architecture

### What are the moving pieces, and how do they talk to each other?
The system has three layers:
1. **Frontend SPA (`/client`):** A React + Vite + Tailwind CSS single-page application. All network calls go through a centralized API client (`src/api/client.js`) over HTTPS JSON, which attaches `Authorization: Bearer <token>` from `localStorage` and intercepts `401` responses to clear stale sessions.
2. **Backend REST API (`/server`):** A Node.js + Express application split into thin route handlers (`src/routes/`), auth and role guards (`src/middleware/auth.js`), row-level visibility helpers (`src/services/accessService.js`), and isolated domain services (`pipelineService`, `bulkService`, `feedbackService`, `exportService`, `dashboardService`, `alertService`).
3. **Relational Database:** PostgreSQL hosted on Supabase, accessed exclusively from `/server` via Prisma ORM v6 (`src/lib/prisma.js`). The frontend never talks to Supabase directly; every authorization, state machine, and pagination rule is enforced on the Express server.

### Where does each piece run?
- **Frontend (`/client`):** Deployed as a static SPA on **Vercel** (`https://busy-infotech-sage.vercel.app`) with `client/vercel.json` rewriting all routes to `/index.html` so deep links and browser refreshes work cleanly.
- **Backend (`/server`):** Deployed as a Node.js web service on **Render** (`https://busy-hiring-pipeline-api.onrender.com`) on port `5001`, with `Access-Control-Expose-Headers: Content-Disposition` configured so cross-origin CSV downloads preserve the server's filename.
- **Database:** Hosted on **Supabase PostgreSQL** (cloud), using the PgBouncer transaction pooler (`DATABASE_URL` on port `6543` with `?pgbouncer=true`) for runtime API queries and the direct connection (`DIRECT_URL` on port `5432`) for Prisma migrations and seeding.

### What is the request path for one representative user action, end to end?
**Action:** A recruiter clicks **"Advance to Interview"** on a candidate currently in `SCREENING`.
1. **Client:** `ApplicationDetailPage` calls `applicationsApi.advance(id)`, which sends `POST https://busy-hiring-pipeline-api.onrender.com/api/applications/:id/advance` with the recruiter's `Authorization: Bearer <jwt>` header.
2. **Middleware (`requireAuth` + `requireRole('RECRUITER')`):** Express verifies the JWT signature and reloads the `User` row from PostgreSQL to confirm the account still exists and holds `role === 'RECRUITER'` (otherwise returning `401` or `403`).
3. **Domain Service (`pipelineService.advanceApplication`):** Inside `prisma.$transaction()`, the service reads the application, checks the linear transition map (`APPLIED -> SCREENING -> INTERVIEW -> OFFER -> HIRED`), and verifies that advancing one step lands on `INTERVIEW` (if the candidate is already `HIRED` or `REJECTED`, or an illegal skip was requested, it throws a `400` error explaining the exact rule).
4. **Atomic Persistence & Concurrency Guard:** The transaction executes a conditional `updateMany` matching both `id` and `currentStage: 'SCREENING'`—setting `currentStage = 'INTERVIEW'` and `stageEnteredAt = now()`. If another recruiter moved the candidate milliseconds earlier (`count === 0`), the transaction aborts and returns `409 Conflict`. Otherwise, it inserts an immutable `TimelineEvent` (`eventType: 'STAGE_CHANGED'`, `fromStage: 'SCREENING'`, `toStage: 'INTERVIEW'`, `actorId`) in the same transaction.
5. **Response & UI Sync:** The server returns the updated application (`200 OK`). The client refreshes the candidate's stage badge, appends the new event to the read-only timeline, and updates the global stalled-alert count badge in the navbar if the candidate had been stalled.

### What did you decide *not* to build, and why?
- **Public Self-Registration (`/signup`):** Omitted because an internal ATS stores confidential compensation offers, candidate contact details, and private interviewer notes. Allowing anyone on the internet to sign up and select a role would be a severe security flaw; accounts are pre-provisioned instead.
- **Binary Resume File Uploads (S3 / Supabase Storage):** Omitted to keep scope focused on core ATS state-machine invariants, role-based access control, and auditability rather than external storage bucket credentials.
- **Email / Slack Alert Webhooks:** Stalled-application alerts (>10 days in stage) are surfaced through an in-app navigation badge and triage view rather than external SMTP/webhook integrations that would require third-party credentials to evaluate.