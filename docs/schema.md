# Schema

### Table by table: what columns and types does each one have?

1. **`User`**
   - `id`: `String` (Primary Key, `cuid`)
   - `email`: `String` (Unique)
   - `passwordHash`: `String` (bcrypt hash)
   - `name`: `String`
   - `role`: `Role` enum (`RECRUITER` | `INTERVIEWER`)
   - `createdAt`: `DateTime` (default `now()`)
   - `updatedAt`: `DateTime` (`@updatedAt`)

2. **`JobOpening`**
   - `id`: `String` (Primary Key, `cuid`)
   - `title`: `String`
   - `department`: `String`
   - `description`: `String`
   - `status`: `OpeningStatus` enum (`OPEN` | `CLOSED`, default `OPEN`)
   - `isArchived`: `Boolean` (default `false`)
   - `createdAt`: `DateTime` (default `now()`)
   - `updatedAt`: `DateTime` (`@updatedAt`)

3. **`Application`**
   - `id`: `String` (Primary Key, `cuid`)
   - `jobOpeningId`: `String` (Foreign Key $\rightarrow$ `JobOpening.id`, `onDelete: Cascade`)
   - `candidateName`: `String`
   - `candidateEmail`: `String`
   - `source`: `String`
   - `notes`: `String?` (nullable)
   - `currentStage`: `PipelineStage` enum (`APPLIED` | `SCREENING` | `INTERVIEW` | `OFFER` | `HIRED` | `REJECTED`, default `APPLIED`)
   - `previousStage`: `PipelineStage?` (nullable; stores prior active stage when `currentStage === 'REJECTED'`)
   - `stageEnteredAt`: `DateTime` (default `now()`; reset whenever `currentStage` changes)
   - `createdAt`: `DateTime` (default `now()`)
   - `updatedAt`: `DateTime` (`@updatedAt`)

4. **`ApplicationInterviewer`**
   - `applicationId`: `String` (Foreign Key $\rightarrow$ `Application.id`, `onDelete: Cascade`)
   - `interviewerId`: `String` (Foreign Key $\rightarrow$ `User.id`, `onDelete: Cascade`)
   - `assignedAt`: `DateTime` (default `now()`)
   - *Primary Key:* Composite `@@id([applicationId, interviewerId])`

5. **`TimelineEvent`**
   - `id`: `String` (Primary Key, `cuid`)
   - `applicationId`: `String` (Foreign Key $\rightarrow$ `Application.id`, `onDelete: Cascade`)
   - `actorId`: `String` (Foreign Key $\rightarrow$ `User.id`)
   - `eventType`: `TimelineEventType` enum (`CREATED` | `STAGE_CHANGED` | `REJECTED` | `REINSTATED` | `FEEDBACK`)
   - `fromStage`: `PipelineStage?` (nullable)
   - `toStage`: `PipelineStage?` (nullable)
   - `comment`: `String?` (nullable)
   - `createdAt`: `DateTime` (default `now()`)

6. **`AlertDismissal`**
   - `id`: `String` (Primary Key, `cuid`)
   - `applicationId`: `String` (Foreign Key $\rightarrow$ `Application.id`, `onDelete: Cascade`)
   - `dismissedStage`: `PipelineStage`
   - `dismissedAt`: `DateTime` (default `now()`)
   - *Unique Constraint:* `@@unique([applicationId, dismissedStage])`

### Which relationships are one-to-many, and which are many-to-many?
- **One-to-Many (`1:N`):**
  - `JobOpening` $\rightarrow$ `Application` (one opening has many candidate applications).
  - `Application` $\rightarrow$ `TimelineEvent` (one application has many chronological audit/feedback events).
  - `User` $\rightarrow$ `TimelineEvent` (one user/actor authors many timeline events).
  - `Application` $\rightarrow$ `AlertDismissal` (one application can have dismissals recorded across different pipeline stages).
- **Many-to-Many (`M:N`):**
  - `Application` $\leftrightarrow$ `User` (Interviewers), modeled explicitly through the **`ApplicationInterviewer`** join table with a composite primary key `(applicationId, interviewerId)`.

### Which constraints are enforced by the database, and which by application code — and why did you draw the line there?
- **Enforced by the Database (PostgreSQL):**
  - Primary keys, foreign key referential integrity (`onDelete: Cascade` from opening $\rightarrow$ application $\rightarrow$ timeline/panel/dismissals), `User.email` uniqueness, `ApplicationInterviewer` composite PK preventing duplicate panel assignments, `AlertDismissal` unique `(applicationId, dismissedStage)` constraint, non-null columns, and PostgreSQL enum types (`Role`, `OpeningStatus`, `PipelineStage`, `TimelineEventType`). These are static structural invariants that must hold regardless of which script or endpoint writes to the database.
- **Enforced by Application Code (Express Services):**
  - **Linear stage transitions & `previousStage` restoration (`pipelineService.js`):** Validating that `SCREENING` can only advance to `INTERVIEW` (never skipping to `OFFER`), requiring `previousStage` on `REINSTATED`, and returning domain-specific `400` explanations are stateful workflow rules best expressed in service code with optimistic concurrency (`updateMany` matching `currentStage`).
  - **Interviewer role validation on panel assignment:** Foreign keys only check that `interviewerId` exists in `User`; `applicationService.js` verifies `user.role === 'INTERVIEWER'` so a recruiter ID cannot be assigned to an interview panel.
  - **Append-only `TimelineEvent` immutability:** Enforced by exposing zero `PUT`, `PATCH`, or `DELETE` endpoints or service methods for `TimelineEvent` (verified by automated source-code and route scans in `verify-api.js`).

### What did you deliberately denormalise?
- **`Application.currentStage`, `Application.previousStage`, and `Application.stageEnteredAt`:** Technically, an application's current stage, prior stage before rejection, and exact timestamp of entering its current stage could be derived by querying and sorting `TimelineEvent` rows for every candidate. Storing them directly on `Application` avoids expensive lateral subqueries/window functions on every paginated candidate list (`GET /api/applications`), dashboard aggregation (`GET /api/dashboard`), and stalled-alert scan (`GET /api/alerts`), while `prisma.$transaction()` guarantees they stay 100% synchronized with `TimelineEvent`.

### What would break first if this had 100x the data?
At 100x scale (~2,500+ applications and ~10,000+ timeline events, or multi-tenant volume):
1. **Case-Insensitive Substring Search (`ILIKE '%term%'`) on `Application`:** In `GET /api/applications`, `contains` with `mode: 'insensitive'` on `candidateName` and `candidateEmail` cannot use a standard B-tree index and degrades into sequential scans as rows grow. Adding PostgreSQL `pg_trgm` GIN indexes on `(candidateName, candidateEmail)` would keep search fast.
2. **Per-Request `User` Lookup in `requireAuth`:** Querying `User` on every API call adds an extra database round trip (~230 ms over remote connections). Adding a short-lived in-memory/Redis TTL cache (e.g., 30–60 seconds) keyed by `userId` would eliminate ~95% of auth DB queries while still revoking access promptly.
3. **CSV Export Memory Buffering (`exportService.js`):** Currently, `GET /api/applications/export/csv` loads all matching rows into memory and builds a single CSV string before sending the response. At 100x rows, streaming rows directly to the Express response stream via cursor pagination would prevent memory spikes.