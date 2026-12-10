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

- **Chose:**
- **Rejected:**
- **Why:**

## Decision 3

- **Chose:**
- **Rejected:**
- **Why:**

## Decision 4

- **Chose:**
- **Rejected:**
- **Why:**

## Decision 5

- **Chose:**
- **Rejected:**
- **Why:**
