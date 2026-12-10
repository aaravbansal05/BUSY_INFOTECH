# Decisions

Log the decisions that actually shaped this codebase — the ones where a real alternative existed and
you picked one. At least five entries. For each: what you chose, what you rejected, and why. At least
one entry must be a decision you later reversed — say what changed your mind. It can be any entry
below, not necessarily the last one; add a **Later reversed:** line to whichever one it is.

## Decision 1

- **Chose:** PostgreSQL (via Supabase) with Prisma ORM for the database layer.
- **Rejected:** MongoDB (document store).
- **Why:** Even though I have built several earlier projects with MongoDB, a hiring pipeline has strict relational rules that fit SQL much better. Specifically: (1) many-to-many interviewer assignments (`application_interviewers`) and foreign key constraints prevent invalid states at the database level rather than relying solely on application code; (2) Goal 6 requires server-side multi-field filtering, sorting, and pagination, and Goal 8 requires weekly aggregations over the last 12 weeks, which are cleaner and less error-prone in SQL than multi-stage MongoDB aggregation pipelines; and (3) bulk actions (Goal 7) and immutable timeline logging (Goal 9) benefit from ACID transactions so an application's stage and its audit event never go out of sync.

## Decision 2

- **Chose:** Keying `AlertDismissal` strictly on `(applicationId, dismissedStage)` so dismissing a stalled candidate silences the alert until they advance to a different stage.
- **Rejected:** A boolean `isAlertDismissed` flag directly on the `Application` row.
- **Why:** A single boolean flag on `Application` would permanently silence a candidate across the rest of the pipeline once dismissed in `Applied` or `Screening`, violating Goal 10's requirement that the alert reappears if the candidate moves to a later stage and stalls for >10 days again.
- **Later reversed:** During Step 3 edge-case testing, I realized `(applicationId, dismissedStage)` alone still had a bug: if a candidate's alert was dismissed while in `Interview`, and they were later `Rejected` and `Reinstated` back into `Interview` where they stalled for >10 days a second time, matching only `(applicationId, dismissedStage)` would keep them silenced forever. I updated the active-dismissal check in `alertService.js` to also require `dismissedAt >= application.stageEnteredAt` (and refresh `dismissedAt` on upsert), so every fresh entry into a stage can trigger a new alert if it stalls.

## Decision 3

- **Chose:** Closed authentication (`POST /api/auth/login` only) for pre-provisioned recruiter and interviewer accounts, with no public sign-up page or endpoint.
- **Rejected:** Adding a public `/signup` flow with a role selector.
- **Why:** An internal hiring pipeline holds sensitive offer details, candidate PII, and private interview evaluations. Public self-registration would allow unauthorized external users to register accounts and inspect internal recruiting data. Pre-seeded accounts with one-click demo login buttons satisfy evaluation ergonomics without compromising the security boundary.

## Decision 4

- **Chose:** Per-candidate isolated transactions inside `bulkService.js`, returning `{ succeeded, failed }` with per-candidate reasons.
- **Rejected:** Wrapping the entire bulk selection in a single all-or-nothing database transaction.
- **Why:** Goal 7 requires that selecting a mixed batch (e.g., 3 candidates in `Screening` and 1 already `Hired`) advances the 3 eligible candidates while refusing the 1 ineligible candidate with an explanation. An all-or-nothing transaction would roll back the 3 valid advances because of 1 invalid selection.

## Decision 5

- **Chose:** Conditional `updateMany` optimistic concurrency guards (`where: { id, currentStage }`) on every stage transition, returning `409 Conflict` if the stage changed concurrently, plus reloading the `User` row in `requireAuth`.
- **Rejected:** Unconditional `update({ where: { id } })` stage writes and purely stateless JWT role checks.
- **Why:** Without an expected-stage guard on the update, two recruiters clicking "Advance" simultaneously could advance a candidate twice or log duplicate `STAGE_CHANGED` timeline events. Similarly, reloading the `User` record on each authenticated request ensures a deactivated user or changed role takes effect immediately rather than staying valid for the full 8-hour JWT lifetime.