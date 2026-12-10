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

### What you got
- Express server skeleton, Prisma v6 schema (`schema.prisma`), initial migration (`init`), `/api/health` endpoint, and an idempotent seed script (`seed.js`) with 25 candidates, 94 timeline events, 20 panel assignments, a reinstated candidate example, and a re-triggered alert dismissal example.

### What you corrected
- **Supabase Transaction Pooler (`pgbouncer=true`):** When running the seed script twice to verify idempotency, Prisma threw a prepared-statement error on Supabase's port `6543` transaction pooler because `DATABASE_URL` was missing `?pgbouncer=true`. I updated `DATABASE_URL` in `/server/.env` to include `?pgbouncer=true` and removed the placeholder brackets around the password.
- **Additional Indexes:** Reviewed the generated `schema.prisma` and kept two extra indexes Claude suggested—on `ApplicationInterviewer(interviewerId)` (for fast interviewer dashboard lookups) and `TimelineEvent(applicationId, createdAt)` (for chronological audit queries)—so core queries avoid full-table scans.
