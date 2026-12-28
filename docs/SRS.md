# UniSync — Software Requirements Specification (SRS)

| Field | Value |
|---|---|
| Document version | 1.0 (Finalized for MVP development) |
| Date | 2026-12-21 |
| Product | UniSync — Smart Academic Scheduling, Conflict Detection and Student Workload Management System |
| Basis | Project proposal shared by the project owner + decisions D-01 to D-10 (Section 10) |
| Status | Approved baseline for the MVP (v1.0) build |

---

## 1. Introduction

### 1.1 Purpose

This document specifies the requirements for **UniSync**, a centralized web-based academic coordination platform for a university (initially one programme per installation). It refines the original proposal into testable, implementation-ready requirements for the MVP (version 1.0) and separates later-phase features.

UniSync lets lecturers manage academic activities for the course offerings they teach, while a centralized calendar and a rules-based scheduling engine warn about clashes **before** an activity is published. Students get a personalized calendar, a workload view, and a way to report clashes. A **Coordinator** (a lecturer with limited, programme-scoped coordination access) and an **Administrator** (full access) oversee and resolve scheduling problems.

The document is the reference for development, UI/UX, testing (acceptance tests map to FR IDs), and future maintenance.

### 1.2 Product Scope

**In scope for MVP (v1.0):**

- Role-based accounts: **Student, Lecturer, Coordinator (lecturer with limited extra access), Admin (full access)**.
- Academic structure: programmes, terms, courses, course offerings, lecturer assignment, coordinator assignment, student accounts and enrolments (manual entry + CSV import).
- Activity management: sessions (`LECTURE`, `TUTORIAL`, `LAB`, `PRESENTATION`, `EXAM`, `QUIZ`, `OTHER_SESSION`) and deadlines (`ASSIGNMENT`, `OTHER_DEADLINE`); draft → publish; weekly recurring sessions; reschedule with reason; cancel with reason; conducting lecturer per activity.
- Centralized calendar with role-appropriate visibility and change indicators.
- Automatic conflict detection: time overlap + shared enrolled students; same conducting-lecturer clashes.
- Conflict warnings with affected student count/list, overlap duration, and override-with-reason workflow.
- Rule-based alternative slot suggestions (sessions) and alternative date suggestions (deadlines) — no AI.
- Deadline workload analysis using configurable rolling-window rules.
- Student conflict reporting with confirmations and de-duplication.
- In-app notifications (polling) and deadline reminders (scheduled job).
- Activity change history, administrative audit log, overrides log.
- Admin dashboard, workload overview heat table, workload threshold settings.
- Built-in demo dataset (seed script) for demonstration and acceptance testing (no university data integration).

**Out of scope for MVP (deferred to Phase 2 or later):**

- Student availability polls (designed in FR-H; Phase 2).
- Real-time push (WebSocket), web push/FCM, PWA/offline support.
- Email notifications and self-service "forgot password" emails.
- ICS/Google Calendar export or sync.
- Room/venue resource management and room-clash detection (Venue is free text in MVP).
- Self-registration and student self-enrolment.
- AI/ML features, LMS integration, mobile app, multi-university tenancy.
- Multi-language UI (English UI for MVP; text kept translation-ready).

### 1.3 Definitions

| Term | Meaning |
|---|---|
| Programme | Degree programme / batch (e.g., BSc (Hons) Information Technology). |
| Term | Semester/academic term with start and end dates. Only one term is active at a time. |
| Course | Catalogue course (code, title, credits, owning programme). |
| Course Offering | An instance of a course in a term (with a section label). Activities, lecturers, coordinators' scope and enrolments attach to an offering. |
| Session | A time-bound activity occupying an interval (lecture, tutorial, lab, presentation, exam, quiz). |
| Deadline | An activity with a due date/time but no occupied interval (assignment, other deadline). |
| Activity | Umbrella term for sessions and deadlines. |
| Enrolled student set of an offering | Students with an enrolment record in that offering. |
| Student conflict | Two published/compared sessions overlap in time **and** at least one student is enrolled in both offerings. |
| Lecturer clash | Two sessions overlap in time and have the same conducting lecturer. |
| Override | Publishing, rescheduling, or coordinating despite a detected conflict/workload warning, with a mandatory written reason, recorded and auditable. |
| Workload concentration | Deadlines (count or estimated effort) of a student's enrolled offerings exceeding a threshold inside a rolling window. |
| Coordinator | A lecturer account with additional limited permissions scoped to the programme(s) they coordinate. |
| Active term | The term flagged as currently active; default context for lists and new schedules. |
| MVP / Phase 2 | Must-have first release / later-phase features (Section 9). |

### 1.4 Priority Notation (MoSCoW)

- **M (Must)** — required for MVP.
- **S (Should)** — implemented in MVP when cheap; otherwise Phase 2.
- **C (Could)** — optional; Phase 2 unless time allows.
- **(P2)** — explicitly Phase 2.

### 1.5 Conventions

- "The system shall…" denotes a mandatory requirement.
- Date/times are stored in UTC (`timestamptz`) and displayed in **Asia/Colombo** (UTC+05:30, no daylight saving).
- Time intervals use half-open semantics `[start, end)`.
- **[A]** marks an assumption (Section 2.5); all other statements are decided requirements.

---

## 2. Overall Description

### 2.1 Product Perspective

UniSync is a single, standalone, full-stack web application (one codebase, one deployment):

```
Browser (React 19 UI, Tailwind CSS, FullCalendar, responsive)
        │ HTTPS
        ▼
Next.js 16 (App Router)
  ├─ Pages / layouts by role group (student, lecturer/coordinator, admin)
  ├─ REST Route Handlers  /api/v1/*   (JSON, session cookie auth)
  └─ Server modules (domain services)
        ├─ auth            (sessions, password hashing, login throttling)
        ├─ academic        (programmes, terms, courses, offerings, enrolments, imports)
        ├─ activities      (CRUD, series generation, publish/reschedule/cancel, history)
        ├─ scheduling      (conflict detection, slot suggestions, workload analysis)
        ├─ reports         (conflict reports, confirmations, dedup)
        ├─ notifications   (in-app fan-out, deadline reminder job)
        └─ admin           (dashboard, overrides, settings, audit, exports)
        │
        ▼
PostgreSQL 16+ (Drizzle ORM, SQL migrations)
```

The logical three-tier architecture (Presentation → REST API/business logic → Database) is preserved inside a modular monolith; it is not split into separate frontend/backend deployments.

### 2.2 User Classes, Roles and Permission Matrix

Each user has exactly one role: `STUDENT`, `LECTURER`, `COORDINATOR`, or `ADMIN`.

- **STUDENT** — views personal calendar, enrolled offerings, own workload, activity history, notifications; submits and confirms conflict reports; edits own profile.
- **LECTURER** — manages activities of offerings assigned to them (create/edit drafts, weekly series, publish, reschedule, cancel), runs conflict checks and slot suggestions, views read-only term schedule, views conflict reports and workload overview for own offerings, handles own notifications.
- **COORDINATOR** — a lecturer who can also be assigned by ADMIN as coordinator of one or more programmes. In addition to all LECTURER abilities, for offerings belonging to coordinated programmes: view all published activities, reschedule or cancel any published activity with a mandatory reason, review and resolve/dismiss conflict reports (reporter identity hidden), view overrides log, affected student lists, workload overview heat table and a programme-scoped dashboard.
- **ADMIN** — full access: manage programmes, terms, courses, offerings, lecturer and coordinator assignments, student accounts, enrolments and CSV imports; configure workload settings; view everything across all terms and programmes; resolve/dismiss any conflict report and see reporter identity; view audit logs and global dashboard; perform any activity action.

| Capability | Student | Lecturer | Coordinator | Admin |
|---|---|---|---|---|
| Personalized calendar of enrolled offerings | ✓ | — | — | — |
| Own offerings calendar (incl. drafts) | — | ✓ | ✓ | ✓ |
| Read-only published calendar, all offerings (active term; course-level info) | — | ✓ | ✓ | ✓ (all terms, all statuses) |
| Create / edit / publish activities (assigned offerings) | — | ✓ | ✓ | ✓ (any offering) |
| Reschedule / cancel a PUBLISHED activity | — | own offerings | own offerings + any published activity in coordinated programmes (active term) | any |
| View affected student names for a conflict | — | conflicts involving own offerings | conflicts involving coordinated programmes | all |
| Submit / confirm conflict reports | ✓ | — | — | — |
| View conflict reports | reports on own enrolments (reporter hidden) | reports involving own offerings (reporter hidden, no confirm list) | reports involving coordinated programmes (reporter hidden) | all |
| Resolve / dismiss conflict reports | — | — | coordinated programmes | all |
| View reporter identity | — | — | — | ✓ |
| Workload: personal view | ✓ | — | — | — |
| Workload overview (aggregate) | — | own offerings | own offerings + coordinated programmes | all |
| Overrides log | — | — | coordinated programmes | all |
| Dashboard | — | own summary | programme-scoped | global |
| Manage users, roles, coordinator assignment | — | — | — | ✓ |
| Manage programmes, terms, courses, offerings, lecturers, enrolments, CSV imports | — | — | — | ✓ |
| Configure workload settings | — | — | — | ✓ |
| View audit log | — | — | — | ✓ |

Notes:

- Students never see other students' identities or enrolment lists. Lecturers/coordinators see affected student names only where the student set is needed to resolve conflicts in their scope.
- Reporter identity is visible to ADMIN only; lecturers/coordinators see descriptions and confirmation counts.
- "Coordinated programmes" = programmes linked to the coordinator in `programme_coordinators`.
- Offering lecturer assignment may reference users with role `LECTURER` or `COORDINATOR`.

### 2.3 Operating Environment

- Runtime: Node.js 22 LTS (development), serverless Node.js runtime (Vercel).
- Framework: Next.js 16.5 (App Router) + React 19 + TypeScript 5, Tailwind CSS 4, FullCalendar 6 (MIT/free standard plugins: dayGrid, timeGrid, list).
- Backend logic: Next.js Route Handlers (`/api/v1/*`) + domain service modules; Zod validation; `bcryptjs` password hashing.
- Database: PostgreSQL 16+; Drizzle ORM + `drizzle-kit` SQL migrations; local development via Docker (`postgres:16-alpine`).
- Authentication: opaque session token (256-bit random) stored hashed in the `sessions` table; delivered in an `HttpOnly`, `Secure` (production), `SameSite=Lax` cookie (`unisync_session`), 7-day expiry, revocable server-side.
- Hosting (all free tiers): Vercel Hobby (web app + API + daily cron) and Neon Free (or Supabase Free) PostgreSQL. Domain: `*.vercel.app`. Local development: Docker Postgres. Total running cost target: USD 0.
- Testing: Vitest (unit/integration), Playwright (E2E smoke; Phase 1 if time allows), manually scripted UAT.
- Version control: Git + GitHub (private repository), GitHub Actions CI optional for MVP.

### 2.4 Design Constraints

- Solo development project; free services only; no paid third-party dependencies.
- No AI/ML components: conflict, suggestion, and workload logic is deterministic and rule-based.
- Final scheduling authority remains with lecturers/coordinators; the system warns and recommends. Overrides are allowed with a mandatory reason and are auditable.
- English UI and API error messages for MVP.
- One active term at a time; all scheduling data is term-scoped and retained across terms.
- Weekly recurring sessions are stored as generated individual activity instances (so each instance can be rescheduled/cancelled independently).

### 2.5 Assumptions and Dependencies

| ID | Assumption / Dependency |
|---|---|
| AS-01 | No official university data integration is available (solo academic project). Demo/seed data and admin-entered data (UI + CSV import) are the data source. |
| AS-02 | Academic staff are responsible for keeping their activities up to date; the Coordinator/Admin can correct published activities when needed. |
| AS-03 | A term has explicit start/end dates; conflict detection is evaluated only among offerings of the same term. |
| AS-04 | Asia/Colombo (UTC+05:30, fixed) is the only display time zone. |
| AS-05 | Suggested-slot working hours (default 08:00–18:00, Monday–Saturday) are configurable per term and apply only to suggestions. |
| AS-06 | Vercel Hobby cron triggers at most once per day; deadline reminders are generated by one daily job at 08:00 Asia/Colombo (see FR-I3). If the Vercel plan restricts cron, reminders can be triggered manually by an ADMIN or via an external free scheduler calling the same secret-protected endpoint with the same idempotent result. |
| AS-07 | Login throttling is implemented with database-backed counters (works across serverless instances). |
| AS-08 | A coordinator is not a separate account type for teaching; a COORDINATOR user can be assigned as a lecturer to offerings like a LECTURER. |

---

## 3. Functional Requirements

Each requirement has an ID, priority (M/S/C/P2), and description.

### FR-A. Authentication and Account Management

| ID | Pri | Requirement |
|---|---|---|
| FR-A1 | M | Users log in with email and password. On success the system creates a server-side session, sets an `HttpOnly`, `Secure` (in production), `SameSite=Lax` cookie with a random 256-bit token (stored only as SHA-256 hash in DB), valid for 7 days. |
| FR-A2 | M | Users can log out; the current session is revoked server-side and the cookie cleared. |
| FR-A3 | M | Users can view and edit their own basic profile (full name, contact number). Email, role, registration number, and programme are read-only for non-admins. |
| FR-A4 | M | Accounts are created by ADMIN with a temporary password and `mustChangePassword = true`. On first login the user must set a new password before using any other page/API (checked server-side). |
| FR-A5 | M | ADMIN can create/edit users (students, lecturers, coordinators, admins), change a user's role/status, deactivate/reactivate accounts, and reset a password (new temporary password shown once). Changing password or deactivating a user revokes all their sessions. |
| FR-A6 | M | Deactivated users cannot log in; active sessions are rejected on next request. Published data created by them is retained. |
| FR-A7 | M | Login throttling: after 5 failed attempts for an email within 15 minutes, further attempts are rejected generically for 15 minutes (DB-backed counters `failed_login_attempts`, `locked_until`); successful login resets the counters. Error messages never reveal whether the email exists. |
| FR-A8 | M | Every API endpoint and page enforces role-based authorization on the server (not only in the UI), including ownership checks for offerings and coordinator scope checks. |
| FR-A9 | P2 | Self-service "forgot password" by email with single-use, time-limited reset token (requires an email provider). |
| FR-A10 | M | Password policy: minimum 8 characters, at least one letter and one number; password hashed with bcrypt (cost ≥ 10). |

### FR-B. Academic Structure, Users and Enrolment Administration

| ID | Pri | Requirement |
|---|---|---|
| FR-B1 | M | ADMIN can create, view, update, and deactivate programmes (code unique, name). |
| FR-B2 | M | ADMIN can create and edit terms (name unique, start date, end date; end > start). ADMIN can mark exactly one term as active; marking a term active deactivates the previously active term. |
| FR-B3 | M | ADMIN can create, view, update, and deactivate courses (code unique, title, credits, owning programme). |
| FR-B4 | M | ADMIN can create and edit course offerings (course + term + section label; unique per course/term/section) and view offering detail with lecturers, enrolments, and activity counts. |
| FR-B5 | M | ADMIN can assign lecturers (users with role LECTURER or COORDINATOR) to an offering and remove them. |
| FR-B6 | M | ADMIN can assign and remove COORDINATOR users to/from programmes (`programme_coordinators`). Removal immediately reduces their scope on the next request. |
| FR-B7 | M | Students have a unique registration number and belong to a programme. ADMIN can create, view, update, and deactivate student accounts individually. |
| FR-B8 | M | ADMIN can enrol and un-enrol a student in an offering (manual) and view/search the offering's enrolment list (paginated). Un-enrolment is recorded in the audit log. |
| FR-B9 | M | ADMIN can bulk-import students (full name, email, registration number, programme code) and enrolments (offering identity, student email or registration number) from CSV with a downloadable template. The import returns a per-row result (created / enrolled / skipped duplicate / error with reason) and supports up to 5,000 rows per file; valid rows are applied in one transaction. |
| FR-B10 | M | CSV import files are validated (type, size ≤ 1 MB, required columns, row limit, UTF-8). Invalid files are rejected without changes; partial row errors are reported and valid rows are imported (header errors abort the whole import). |
| FR-B11 | M | Only ADMIN can manage users, academic structure, enrolments, and settings. Lecturers/Coordinators have read-only access to the structure needed for their views. |
| FR-B12 | S | Admin can create an offering by copying offerings (course + section + lecturers, without activities/enrolments) from a previous term. |
| FR-B13 | M | Admin user list supports filtering by role, programme, active status and searching by name/email/registration number; student list likewise. |

### FR-C. Activity Management

Activity types and kinds:

- Session types (`schedulingKind = SESSION`): `LECTURE`, `TUTORIAL`, `LAB`, `PRESENTATION`, `EXAM`, `QUIZ`, `OTHER_SESSION`.
- Deadline types (`schedulingKind = DEADLINE`): `ASSIGNMENT`, `OTHER_DEADLINE`.
- SESSION requires `startAt < endAt`. DEADLINE requires `dueAt` and an effort estimate (`estimatedHours`, defaulted by type if not provided).

| ID | Pri | Requirement |
|---|---|---|
| FR-C1 | M | A LECTURER/COORDINATOR (for an offering they are assigned to) or ADMIN can create a DRAFT activity with: offering, type, title, description (optional), location/venue text (optional), time fields per kind, conducting lecturer (defaults to the creating lecturer when they are assigned to the offering; ADMIN selects among the offering's lecturers or leaves it empty), and estimated hours for deadlines (default applied if blank). |
| FR-C2 | M | A LECTURER/COORDINATOR can create a recurring weekly session series: title, type, start time, duration (minutes), one or more weekdays (Mon–Sun), start date, end date (within the offering's term dates, end ≥ start), conducting lecturer. The system previews all generated dates and saves them as DRAFT activities linked to one series (`seriesId`). |
| FR-C3 | M | While an activity is DRAFT it can be edited or hard-deleted by its creator or ADMIN (a series' draft instances may be edited/deleted individually; deleting removes the instance, the series definition is retained while instances remain). Drafts are never shown to students and never trigger conflict warnings for other lecturers. |
| FR-C4 | M | Publishing a DRAFT activity runs the conflict and workload checks (FR-E, FR-F) inside the same transaction. If conflicts/warnings exist, publishing requires an override reason (one per conflicting kind); the activity becomes PUBLISHED, appears on calendars, and notifications are sent. |
| FR-C5 | M | Publishing a series publishes all its DRAFT instances atomically. If any instance has conflicts, the override reason applies to all conflicting instances; each conflicting instance is recorded as its own override row. Series publishing is all-or-nothing. |
| FR-C6 | M | A PUBLISHED activity can be rescheduled (new date/time and/or conducting lecturer/location) with a mandatory reason. A rescheduled session is checked for conflicts at the new time; a rescheduled deadline is checked for workload impact. Overrides follow FR-E5/FR-F4. History is recorded and notifications are sent to enrolled students (old → new) and to the offering's lecturers when someone else made the change. |
| FR-C7 | M | A PUBLISHED activity can be cancelled with a mandatory reason. Cancelled activities remain in history, are excluded from conflict detection and workload calculations, and trigger notifications to enrolled students and offerings' lecturers (if not the actor). |
| FR-C8 | M | An individual instance of a series can be rescheduled, edited, or cancelled independently of other instances. Series-level cancellation cancels all non-cancelled instances of the series with `startAt`/`dueAt` on or after a chosen date, with one reason, recorded on each instance; past instances remain published. |
| FR-C9 | M | PUBLISHED/CANCELLED activities are never hard-deleted. Rescheduling/cancelling an activity requires an active term for non-ADMIN users; ADMIN can make corrections in non-active terms. |
| FR-C10 | M | LECTURER/COORDINATOR can create/edit/publish activities only for offerings they are assigned to. COORDINATOR can additionally reschedule/cancel any PUBLISHED activity of offerings in their coordinated programmes in the active term (reason mandatory; recorded in history with actor). ADMIN can perform any activity action in any term. |
| FR-C11 | M | Activity lists (per offering or filtered globally for staff) support filters by status, type, date range, and free-text search of title, paginated. |
| FR-C12 | M | Concurrency: updates to an activity check the row's `version` (optimistic lock). A conflicting concurrent change returns HTTP 409 with a reload message. Conflict checks and saving happen in one database transaction. |
| FR-C13 | S | "Duplicate as draft" copies a session/deadline into a new DRAFT with a chosen date/time. |
| FR-C14 | S | Bulk activity creation for ADMIN via CSV (offering key, type, title, start, end, due, location, etc.) using the same validation and conflict-aware publish rules (imported as DRAFT, then published via UI). |
| FR-C15 | M | Seed/demo dataset script creates realistic demo data (programme, active term, courses, offerings, staff, students, enrolments, published weekly sessions, drafts, deadlines, a reschedule history, an override, a conflict report, notifications). |

### FR-D. Centralized Academic Calendar

| ID | Pri | Requirement |
|---|---|---|
| FR-D1 | M | A STUDENT's calendar shows all PUBLISHED activities of offerings they are enrolled in for a selected term (default active term). |
| FR-D2 | M | A LECTURER/COORDINATOR's calendar shows: PUBLISHED and DRAFT activities of offerings they are assigned to, and a read-only course-level view of all PUBLISHED activities in the active term (title, type, course code, time, location, conducting lecturer display name; no student data). |
| FR-D3 | M | ADMIN's calendar shows all activities (all statuses) across all offerings and terms, with filters by term, programme, offering, type, status, and lecturer. |
| FR-D4 | M | Calendar supports month, week, and list/agenda views, previous/next/today navigation on student/lecturer views, and filters by activity type and course/offering. |
| FR-D5 | M | Rescheduled activities display a "Rescheduled" badge; the activity detail view shows the previous date/time and reason from history. Deadlines appear at their due date/time. Cancelled activities can be shown to staff via a toggle (hidden by default) and are never shown to students. |
| FR-D6 | M | Calendar is responsive; on small screens the list/agenda view is the primary usable view. |
| FR-D7 | M | Clicking an activity opens a detail panel/page with description, location, type, course, time, status, history (role-appropriate), and relevant actions (edit/reschedule/cancel/publish for authorized users). |
| FR-D8 | S | Student dashboard "Upcoming" widget lists the next 7 days of activities and deadlines. |

### FR-E. Automatic Conflict Detection and Resolution

| ID | Pri | Requirement |
|---|---|---|
| FR-E1 | M | For any proposed SESSION interval, the system detects overlaps against existing PUBLISHED sessions of the same term (excluding the activity being edited) using half-open intervals: overlap iff `new.startAt < other.endAt AND new.endAt > other.startAt`. Back-to-back activities are not conflicts. Overlap minutes = `min(endAt) − max(startAt)`. |
| FR-E2 | M | For each overlapping session, the system computes `affected = students(new.offering) ∩ students(other.offering)` (from `enrollments`). If non-empty, a **student conflict** is reported with conflicting activity details (offering/course code, title, type, time, status), overlap minutes, affected count, and the affected student list for authorized roles. |
| FR-E3 | M | A **lecturer clash** is reported when the new session and an overlapping published session have the same non-null `lecturerId` (conducting lecturer). |
| FR-E4 | M | Conflict checks run (a) on demand via API while filling the form, and (b) automatically inside the publish / reschedule / series-publish / coordinator-reschedule transaction. No conflict-free state can be bypassed by concurrent requests; the publish transaction locks relevant rows or serializes per term. |
| FR-E5 | M | If conflicts exist, the UI shows a warning dialog (which activity overlaps, by how long, how many students, and suggestions). Publishing/rescheduling proceeds only with a mandatory override reason; each conflicting activity pair is stored in `conflict_overrides` (kind `CONFLICT`). If no conflict exists, no override is needed. |
| FR-E6 | M | Conflict preview API: `POST /api/v1/activities/conflicts/check` with `{ offeringId, type, startAt, endAt, excludeActivityId? }` returns `{ conflicts: [{ activityId, title, courseCode, type, startAt, endAt, overlapMinutes, affectedStudentCount, affectedStudents (first 10 + total), kind: 'STUDENT'|'LECTURER'|'BOTH' }] }`. Requires offering access (staff) and never returns affected student names to students. |
| FR-E7 | M | **Alternative slot suggestions (sessions):** for an activity's offering, type and duration, and a preferred start, the system searches candidate starts from `max(now, preferred start)` for `suggestRangeDays` days (default 14, max 30) within term dates, allowed weekdays and working hours (`dayStartTime`–`dayEndTime`, default 08:00–18:00, Mon–Sat), on a 15-minute grid. A candidate is **clear** iff it has no student conflict and no conducting-lecturer clash with PUBLISHED sessions (and is not in the past). Clear slots are ranked by: smallest absolute time difference from the preferred start, then earlier date, then earlier time. Up to 5 suggestions are returned with `{ startAt, endAt, clear: true }`; if fewer than 5 clear slots exist, remaining slots are filled with the lowest-conflict candidates marked `clear: false` with `affectedStudentCount`. |
| FR-E8 | M | **Alternative date suggestions (deadlines):** candidate due dates are each day in the search range at the original due time. For each candidate, the system computes the maximum (over enrolled students) rolling-window deadline count and effort hours excluding the current activity. Dates are ranked by lowest resulting max effort hours, then lowest max deadline count, then nearest to the preferred date. Top 5 are returned with resulting counts/effort and a `clear` flag (true when no student would reach Medium threshold). |
| FR-E9 | M | **Overrides log:** ADMIN sees all conflict and workload overrides of a term; COORDINATOR sees overrides for activities of offerings in coordinated programmes. Entries show activity, conflicting activity (if any), kind, reason, overridden by, date/time. |
| FR-E10 | M | **Current clashes panel (ADMIN):** lists pairs of overlapping PUBLISHED sessions in the active term that share students or a conducting lecturer (these exist when an override was used), with affected counts, to help coordinators follow up. |
| FR-E11 | M | Notifications: override events notify ADMIN and coordinators of the programmes of both affected offerings (excluding the actor). |
| FR-E12 | P2 | Room/venue clash detection using a managed room catalogue. |

### FR-F. Assignment Deadline and Workload Analysis

| ID | Pri | Requirement |
|---|---|---|
| FR-F1 | M | DEADLINE activities carry `estimatedHours` (number > 0, ≤ 200). If left blank, the term setting's default applies (`ASSIGNMENT` default 4 h, `OTHER_DEADLINE` default 2 h). |
| FR-F2 | M | Workload is evaluated per student over rolling windows of `windowDays` days (default 7) aligned at 00:00 Asia/Colombo: (a) number of PUBLISHED deadlines due in the window across the student's enrolled offerings, and (b) total `estimatedHours` of those deadlines. The student workload view also shows (c) fixed contact hours = sum of `endAt − startAt` of PUBLISHED sessions per day/week for enrolled offerings. |
| FR-F3 | M | Default thresholds (editable per term by ADMIN): **Medium** when deadlines ≥ 3 **or** effort ≥ 20 h inside any rolling 7-day window; **High** when deadlines ≥ 4 **or** effort ≥ 30 h. |
| FR-F4 | M | Publishing or rescheduling a DEADLINE evaluates the impacted windows for all enrolled students. If any student reaches Medium/High, the lecturer sees a workload warning (window dates, affected student count, maximum count/effort) and must provide an override reason (recorded in `conflict_overrides` with kind `WORKLOAD`; admin/coordinators notified per FR-E11). |
| FR-F5 | M | Student **My Workload** view for a term: week-by-week breakdown (Mon–Sun weeks in Asia/Colombo) of deadlines due (list with course/type/hours), total estimated effort hours, session contact hours, and level per week (OK / MEDIUM / HIGH) based on the rolling-window thresholds. |
| FR-F6 | M | **Workload overview** for ADMIN (whole active term) and COORDINATOR (coordinated programmes) and LECTURER (own offerings, aggregate only): per term week, deadline count and effort hours grouped by offering/programme, highlighting weeks/offerings where thresholds are reached; plus a list of upcoming deadline hotspots. No student names in the overview. |
| FR-F7 | M | Workload warnings are advisory to staff and informational to students; they never hide deadlines or block viewing. |

### FR-G. Student Conflict Reporting

| ID | Pri | Requirement |
|---|---|---|
| FR-G1 | M | A STUDENT can submit a conflict report by selecting two PUBLISHED sessions from their own calendar that overlap in time, plus a short description (≤ 500 chars). The system validates both sessions belong to offerings the student is enrolled in and overlap. |
| FR-G2 | M | Reports are de-duplicated by unordered activity pair: if an `OPEN` or `UNDER_REVIEW` report exists for the pair, the submission adds a confirmation (if the student has not already confirmed) instead of creating a new report; the response indicates the existing report and updated confirmation count. The submitting student is the reporter, not a confirmation; the displayed confirmation count is the number of confirmation rows from other students. |
| FR-G3 | M | Students can view reports for offerings they are enrolled in (activity pair summary, description, confirmation count, status, timestamps; reporter and confirmer identities hidden) and confirm an existing OPEN/UNDER_REVIEW report once (idempotent: confirming twice returns 409/unchanged). |
| FR-G4 | M | Report statuses: `OPEN → UNDER_REVIEW → RESOLVED | DISMISSED`. ADMIN can change status for any report; COORDINATOR can do so for reports where either activity's offering belongs to a coordinated programme. `UNDER_REVIEW` may be set directly from OPEN; RESOLVED/DISMISSED require a resolution note (≤ 500 chars); resolved/dismissed reports cannot be re-opened in MVP. |
| FR-G5 | M | On submission, lecturers of both activities' offerings, coordinators of the affected programmes, and ADMINs are notified (actor excluded). On confirmation, no notification is sent to staff. On status change, the reporter and all confirming students are notified with the new status and resolution note. |
| FR-G6 | M | Report list & detail: ADMIN sees all reports with reporter identity; COORDINATOR sees coordinated-programme reports; LECTURER sees reports involving own offerings; STUDENT sees enrolled-offering reports. Filters: status, offering/term; pagination. |
| FR-G7 | M | A unique partial index guarantees at most one `OPEN`/`UNDER_REVIEW` report per activity pair under concurrency. |

### FR-H. Student Availability Polling (Phase 2 — designed now, built later)

| ID | Pri | Requirement |
|---|---|---|
| FR-H1 | P2 | A LECTURER/ADMIN can create a poll attached to an activity to be rescheduled, with 2–10 candidate slot options pre-checked via the suggestion engine, and an optional closing time. |
| FR-H2 | P2 | Enrolled students respond per option `AVAILABLE` / `NOT_AVAILABLE` / `ABSTAIN`; responses may change until close; one response per student per option. |
| FR-H3 | P2 | Results show availability count/percentage per option and highlight the option with the highest availability among conflict-free options; the lecturer/coordinator applies the chosen slot via the reschedule flow. |
| FR-H4 | P2 | Poll open/close/result notifications to enrolled students and the creator. |

### FR-I. Notification System

| ID | Pri | Requirement |
|---|---|---|
| FR-I1 | M | Every user has an in-app notification center: newest first, paginated (20/page), unread count, mark one as read, mark all as read. Navbar shows unread badge. |
| FR-I2 | M | Notification events and recipients (actor excluded from their own action): **activity published** → enrolled students; **activity rescheduled/cancelled** → enrolled students + offering lecturers; **override on publish/reschedule** → ADMIN + coordinators of affected programmes; **conflict report submitted** → lecturers of both offerings + coordinators of affected programmes + ADMIN; **report status changed** → reporter + confirming students; **deadline reminder** → enrolled students (FR-I3). If a series is published, enrolled students receive a single notification per series per offering (listing the series title and its first/last dates) instead of one per generated instance. |
| FR-I3 | M | Deadline reminders: for each PUBLISHED deadline, each enrolled student gets reminders at 08:00 Asia/Colombo on due date − 3 days and due date − 1 day (if that moment is still in the future). A daily job (`/api/cron/reminders`, protected by `CRON_SECRET`; also runnable via `npm run cron:reminders`) creates reminder rows in `reminders` (unique per activity/student/date) and in-app notifications idempotently. When a deadline is rescheduled, unsent reminders for the old due date are deleted and regenerated for the new due date. If the job runs late, reminders still owed are sent (catch-up), marked with the scheduled date. |
| FR-I4 | M | The frontend polls `GET /api/v1/notifications/unread-count` every 60 seconds, and refreshes notifications on focus/navigation and after marking read. |
| FR-I5 | M | Notifications are retained indefinitely in MVP (no purge job); pagination keeps queries bounded. |
| FR-I6 | P2 | Optional email channel (e.g., Resend/Brevo free tier) for key events with per-user opt-out. |
| FR-I7 | P2 | Real-time delivery via WebSocket/SSE and web push/FCM. |

### FR-J. Activity History and Audit

| ID | Pri | Requirement |
|---|---|---|
| FR-J1 | M | Every activity action writes an immutable `activity_history` row: `CREATED`, `UPDATED` (draft edit), `PUBLISHED`, `RESCHEDULED`, `CANCELLED` with old/new start/end/due timestamps, old/new status, reason, override reference (if any), acting user, timestamp. Series publish records `PUBLISHED` per instance; series cancellation records `CANCELLED` per instance with the shared reason. |
| FR-J2 | M | Students can view the history of PUBLISHED activities of offerings they are enrolled in (actor's name, action, old → new date/time, reason, timestamp). Draft history is not exposed to students. |
| FR-J3 | M | Staff can view history of activities they are authorized to view. |
| FR-J4 | M | A separate `audit_logs` table records administrative and security-relevant actions: login success/failure (at summary level), logout, user create/update/deactivate/role change, password reset, structure create/update/deactivate, lecturer/coordinator assignment changes, enrolment add/remove and CSV import batches, workload settings changes, report status changes, activity deletion of drafts. ADMIN can view/filter the audit log (paginated, newest first). |
| FR-J5 | M | Audit log and history rows are append-only through the application (no update/delete endpoints). |

### FR-K. Reports, Analytics and Settings

| ID | Pri | Requirement |
|---|---|---|
| FR-K1 | M | ADMIN global dashboard for the selected term: counts of offerings, students, lecturers; published sessions; upcoming deadlines; current clash pairs (FR-E10); overrides this term; open conflict reports; workload hotspot weeks. COORDINATOR dashboard shows the same for coordinated programmes. LECTURER dashboard shows own offerings summary only. STUDENT dashboard shows upcoming 7 days (FR-D8), own workload level for the current week, and open reports for enrolled offerings. |
| FR-K2 | M | ADMIN can view/edit workload settings per term: `windowDays`, Medium/High deadline counts, Medium/High effort hours, default hours for assignment/other deadline, suggestion range days (1–30), working hours (start < end), allowed weekdays (non-empty subset). Defaults are created with the term. Changes are audit-logged. |
| FR-K3 | S | CSV export (download) for ADMIN: overrides log, workload overview, conflict reports. |
| FR-K4 | M | Overrides log and clash panel accessible from the admin/coordinator dashboard navigation. |

---

## 4. Business Rules and Core Algorithms

### 4.1 Time and Overlap Rules

- BR-01: Intervals are half-open `[start, end)`; overlap iff `A.startAt < B.endAt AND A.endAt > B.startAt`. Back-to-back is not a conflict. Overlap minutes = `min(A.endAt, B.endAt) − max(A.startAt, B.startAt)`.
- BR-02: Only PUBLISHED activities participate in conflict detection and workload calculations. DRAFT and CANCELLED are ignored (drafts are checked as previews on demand; a RESCHEDULED activity remains PUBLISHED at its new time).
- BR-03: Conflict and workload scope is the same term (offerings of different terms never interact).
- BR-04: Times stored as UTC `timestamptz`; displayed and input as Asia/Colombo (UTC+05:30, no DST). Rolling windows and weeks are aligned at 00:00 Asia/Colombo.
- BR-05: Session validation: `endAt > startAt`, duration ≤ 24 h, start/end within offering term dates (Asia/Colombo dates) for publish; DEADLINE: `dueAt` within term dates at publish; `estimatedHours` 0–200 (defaulted if blank). ADMIN corrections in non-active terms bypass term-date checks only with a warning? — No: they obey the same rules; term dates are corrected by editing the term first if needed.
- BR-06: Publishing an activity whose time is in the past is allowed with a confirmation prompt (flagged `in the past`) to support recording already-held sessions. **[A]**

### 4.2 Affected Students and Clash Classification

- BR-07: For sessions A and B, `affected(A,B) = students(enrol(A.offering)) ∩ students(enrol(B.offering))`.
- BR-08: A student conflict exists iff `overlap(A,B) > 0` AND `|affected(A,B)| > 0`. The system reports overlap minutes and affected count/list.
- BR-09: A lecturer clash exists iff `overlap(A,B) > 0` AND `A.lecturerId = B.lecturerId` (non-null). A pair can be both student conflict and lecturer clash (`kind = BOTH`).
- BR-10: Overlaps with no shared students and different conducting lecturers are not conflicts (e.g., two different batches in the same time slot).
- BR-11: Conflicts are warnings, not hard blocks. Overrides require a reason and are recorded per conflicting pair; ADMIN and coordinators are notified.

### 4.3 Alternative Slot Algorithm (deterministic)

**Sessions**

1. Inputs: offering, session type, duration, preferred start (`now` if not given), search range, term dates, term workload settings (working hours, allowed weekdays, `suggestRangeDays`).
2. Candidate starts: every 15 minutes from `dayStartTime` to `dayEndTime − duration` on allowed weekdays, on dates from `max(termStart, Colombo date of search start)` to `min(termEnd, searchStart + rangeDays − 1)`; skip candidates in the past.
3. For each candidate: collect PUBLISHED sessions in the same term (different or same offering) that overlap the candidate interval and share ≥1 enrolled student with the activity's offering, or have the same conducting lecturer. Candidate is **clear** when none are collected.
4. Clear candidates are sorted by `|candidateStart − preferredStart|` ascending, then candidate start ascending. Take up to 5.
5. If fewer than 5 clear candidates, fill the remainder with candidates having the smallest number of distinct conflicting activities (then smallest affected-student count), sorted by the same proximity order, marked `clear: false`.
6. Output: `{ startAt, endAt, clear, conflictCount, affectedStudentCount }`. Pure function over fetched data; the service fetches relevant published sessions once per request.

**Deadlines**

1. Candidate dates: each date in the range at the deadline's current time-of-day (Asia/Colombo), within term dates, later than now.
2. For each candidate, for each enrolled student in the offering, compute rolling 7-day window totals that include the candidate due moment (existing deadline count and effort excluding the activity itself, plus the candidate). Let `maxCount` and `maxEffort` be the maxima over students.
3. `clear` iff `maxCount < mediumDeadlineCount` AND `maxEffort < mediumEffortHours`.
4. Sort by `maxEffort` ascending, then `maxCount` ascending, then proximity to original due date. Return top 5 with `{ dueAt, maxCount, maxEffort, clear }`.

Performance target: candidate generation and checks complete in p95 ≤ 2 s for ≤ 500 students and ≤ 2,000 published activities per term using set-based queries.

### 4.4 Workload Rules

- BR-12: For each student, considered deadlines are PUBLISHED `ASSIGNMENT`/`OTHER_DEADLINE` activities of offerings where the student has an enrolment, in the selected term.
- BR-13: Rolling window: for a day-granular window ending at day D (Colombo), the window is the W days inclusive of D, i.e. `[D − (W−1) days at 00:00, D+1 day at 00:00)`. Equivalently, for every deadline due timestamp `t`, the windows containing `t` are those ending on days `D` with `date(t) ≤ D ≤ date(t) + (W−1)`. Evaluations for warnings consider windows ending on each affected due date's date through `date + (W−1)`.
- BR-14: `count` = number of distinct deadlines due in the window; `effort` = sum of `estimatedHours`. Level: `HIGH` if `count ≥ highDeadlineCount` or `effort ≥ highEffortHours`; else `MEDIUM` if `count ≥ mediumDeadlineCount` or `effort ≥ mediumEffortHours`; else `OK`.
- BR-15: Student workload view aggregates by calendar week (Monday–Sunday, Asia/Colombo) for display: deadlines due in that week (count, effort, list), session contact hours (absolute hours), and the week's level = the highest level of any rolling window ending within that week for that student.
- BR-16: Deadline publish/reschedule warning: recompute windows impacted by the new due time for all enrolled students; if any student becomes MEDIUM/HIGH in any impacted window, warning includes worst-case count/effort, the window dates achieving it, and the number of students at MEDIUM/HIGH.
- BR-17: Reminder schedule: for each deadline and enrolled student, reminders at (due date − 3 days) 08:00 and (due date − 1 day) 08:00 Colombo; skip schedules in the past at generation time; a reminder on the due date itself is not sent.

### 4.5 Lifecycle Rules

- BR-18: Activity statuses: `DRAFT → PUBLISHED → CANCELLED`; `DRAFT → deleted (hard)`; `PUBLISHED → PUBLISHED` on reschedule/update. `CANCELLED` is terminal. DRAFT cannot be cancelled (delete instead).
- BR-19: Conflict report statuses: `OPEN → UNDER_REVIEW → RESOLVED | DISMISSED`; `OPEN → RESOLVED | DISMISSED` allowed. Confirmations allowed while `OPEN`/`UNDER_REVIEW`. Resolution note mandatory for `RESOLVED`/`DISMISSED`.
- BR-20: Term archive: non-active terms are read-only for activity and structure changes for LECTURER/COORDINATOR. ADMIN can still make corrections in non-active terms. New offerings default to the active term.
- BR-21: Removing a student's enrolment or deactivating a user does not delete existing activities, history, or notifications, but affects future conflict/workload calculations (enrolment is read live).
- BR-22: An offering's activities inherit the offering's term; an activity's offering cannot be changed after creation (create a new activity instead).

---

## 5. Data Requirements

PostgreSQL 16; all primary keys are UUID v4 (`gen_random_uuid()`), timestamps are `timestamptz`, dates `date`, wall-clock times `time`.

### 5.1 Enumerations

| Enum | Values |
|---|---|
| `user_role` | `STUDENT`, `LECTURER`, `COORDINATOR`, `ADMIN` |
| `activity_type` | `LECTURE`, `TUTORIAL`, `LAB`, `PRESENTATION`, `EXAM`, `QUIZ`, `OTHER_SESSION`, `ASSIGNMENT`, `OTHER_DEADLINE` |
| `scheduling_kind` | `SESSION`, `DEADLINE` |
| `activity_status` | `DRAFT`, `PUBLISHED`, `CANCELLED` |
| `report_status` | `OPEN`, `UNDER_REVIEW`, `RESOLVED`, `DISMISSED` |
| `override_kind` | `CONFLICT`, `WORKLOAD` |
| `history_action` | `CREATED`, `UPDATED`, `PUBLISHED`, `RESCHEDULED`, `CANCELLED` |

### 5.2 Tables

| Table | Attributes | Constraints / indexes |
|---|---|---|
| `users` | id, email, password_hash, full_name, role, registration_no (nullable), programme_id (nullable FK programmes), contact_no, is_active (default true), must_change_password (default false), failed_login_attempts (default 0), locked_until, last_login_at, created_at, updated_at | unique(email) (stored lowercase); partial unique(registration_no) where not null; index(role), index(programme_id) |
| `sessions` | id, user_id FK users (cascade), token_hash varchar(64), expires_at, revoked_at, ip_address, user_agent, created_at | unique(token_hash); index(user_id) |
| `programmes` | id, code, name, is_active, created_at, updated_at | unique(code) |
| `terms` | id, name, start_date, end_date, is_active (default false), created_at, updated_at | check(end_date > start_date); partial unique(is_active) where is_active = true |
| `courses` | id, programme_id FK, code, title, credits (integer, default 3), is_active, created_at, updated_at | unique(code); index(programme_id) |
| `course_offerings` | id, course_id FK, term_id FK, section (varchar(40), default 'Main'), created_at, updated_at | unique(course_id, term_id, section); index(term_id) |
| `offering_lecturers` | offering_id FK (cascade), lecturer_id FK users, assigned_at | PK(offering_id, lecturer_id); index(lecturer_id) |
| `programme_coordinators` | programme_id FK (cascade), user_id FK users (cascade), assigned_at | PK(programme_id, user_id); index(user_id) |
| `enrollments` | id, offering_id FK (cascade), student_id FK users (cascade), created_at | unique(offering_id, student_id); index(student_id) |
| `activity_series` | id, offering_id FK, created_by FK users, type (session type), title, description, location, start_time `time`, duration_minutes, days_of_week `integer[]` (1=Mon..7=Sun), start_date, end_date, lecturer_id (nullable FK users), created_at, updated_at | check(duration_minutes > 0), check(end_date >= start_date), check(days_of_week non-empty) — validated in service |
| `activities` | id, offering_id FK, series_id (nullable FK activity_series, on delete set null), type, scheduling_kind, title, description, location, start_at, end_at, due_at, estimated_hours numeric(5,2), lecturer_id (nullable FK users, on delete set null), status (default DRAFT), created_by FK users, updated_by FK users (nullable), published_at, version integer default 0, created_at, updated_at | check(SESSION ⇒ start_at/end_at not null and end_at > start_at); check(DEADLINE ⇒ due_at not null and estimated_hours not null); index(offering_id, status, start_at), index(offering_id, status, due_at), index(series_id), index(lecturer_id, status, start_at), index(status, scheduling_kind, due_at) |
| `conflict_overrides` | id, activity_id FK activities (cascade), conflicting_activity_id (nullable FK activities, set null), kind, reason, overridden_by FK users, created_at | index(activity_id), index(overridden_by) |
| `activity_history` | id, activity_id FK activities (cascade), action, old_start_at, old_end_at, old_due_at, new_start_at, new_end_at, new_due_at, old_status, new_status, old_location, new_location, reason, override_id (nullable FK conflict_overrides, set null), changed_by FK users, changed_at | index(activity_id, changed_at) |
| `conflict_reports` | id, pair_low_activity_id FK activities, pair_high_activity_id FK activities, reporter_id FK users, description, status (default OPEN), resolution_note, resolved_by (nullable FK users), resolved_at, created_at, updated_at | check(pair_low < pair_high); partial unique(pair_low_activity_id, pair_high_activity_id) where status in ('OPEN','UNDER_REVIEW'); index(status), index(reporter_id) |
| `conflict_report_confirmations` | id, report_id FK (cascade), student_id FK users, created_at | unique(report_id, student_id) |
| `notifications` | id, user_id FK users (cascade), type, title, message, link, is_read (default false), created_at, read_at | index(user_id, is_read, created_at); index(user_id, created_at) |
| `reminders` | id, activity_id FK activities (cascade), user_id FK users (cascade), remind_at, sent_at (nullable), created_at | unique(activity_id, user_id, remind_at); index(remind_at) where sent_at is null |
| `workload_settings` | id, term_id FK terms (cascade, unique), window_days (default 7), medium_deadline_count (default 3), high_deadline_count (default 4), medium_effort_hours numeric(5,2) (default 20), high_effort_hours (default 30), default_hours_assignment (default 4), default_hours_other_deadline (default 2), suggest_range_days (default 14), day_start_time `time` (default 08:00), day_end_time `time` (default 18:00), allowed_weekdays integer[] (default {1,2,3,4,5,6}), updated_by FK users, updated_at | unique(term_id) |
| `audit_logs` | id, user_id (nullable FK users, set null), action, entity_type, entity_id, details jsonb, created_at | index(created_at), index(user_id), index(entity_type, entity_id) |

### 5.3 Relationships

- Programme 1—* Course; Programme 1—* User(students); Programme *—* User(coordinators) via `programme_coordinators`.
- Term 1—* CourseOffering; Course 1—* CourseOffering; Term 1—1 WorkloadSettings.
- CourseOffering *—* User(Lecturer/Coordinator) via `offering_lecturers`; CourseOffering *—* User(Student) via `enrollments`.
- CourseOffering 1—* ActivitySeries 1—* Activity (instances); CourseOffering 1—* Activity.
- Activity 1—* ActivityHistory; Activity 1—* ConflictOverride; Activity 1—* Reminder.
- ConflictReport *—1 Activity (low/high); ConflictReport 1—* Confirmation.
- User 1—* Session; User 1—* Notification; User 1—* AuditLog.

### 5.4 State Machines

**Activity:** `DRAFT` → (delete) or → `PUBLISHED` (publish, optional override) → `CANCELLED` (cancel with reason); `PUBLISHED` → `PUBLISHED` via reschedule/update (reason mandatory when time/lecturer changes).

**Conflict report:** `OPEN` → `UNDER_REVIEW` → `RESOLVED` | `DISMISSED`; `OPEN` → `RESOLVED` | `DISMISSED`.

### 5.5 Data Integrity and Retention

- Soft deactivation (`is_active=false`) for programmes, courses, users; hard delete only for DRAFT activities (allowed) — all published/cancelled records retained permanently.
- All foreign keys and hot filter columns indexed as listed. Enrolment removals are audit-logged.
- Migrations are versioned SQL files applied by `drizzle-kit migrate`; the demo seed script (`npm run db:seed`) replaces all data in the target database (development/demo only; refuses to run when `NODE_ENV=production` unless `ALLOW_PROD_SEED=true`).
- No sensitive personal data beyond name, institutional email, registration number, optional contact number.

---

## 6. External Interface Requirements

### 6.1 User Interface (main screens)

**Public / Account**
- `/login` — email + password; generic error; link-free (no self-registration).
- `/change-password` — forced on first login or for temporary passwords; also available from profile.
- `/profile` — name, contact number, read-only email/role/registration number/programme.

**Shared app shell** — top/side navigation adapted to role, unread notification bell (polling), user menu (profile, change password, logout).

**Student**
- `/dashboard` — next 7 days activities/deadlines, current week workload level, active reports for enrolled offerings, unread notifications summary.
- `/calendar` — FullCalendar (month/week/list), filters by type and course; activity detail drawer with "Rescheduled" badge + history; responsive list default on mobile.
- `/workload` — My Workload: term weeks with deadlines list, effort hours, contact hours, level indicators.
- `/reports` — my submitted reports, reports for enrolled offerings, New Report form (select two overlapping sessions from own calendar + description), confirm button.
- `/notifications`, `/profile`.

**Lecturer / Coordinator**
- `/dashboard` — own offerings (active term) with counts (drafts, published, upcoming), conflicts requiring attention / open reports (coordinator: programme scope), workload hotspot summary, unread notifications.
- `/offerings` — list of offerings assigned (and for coordinator, coordinated-programme offerings read-only); `/offerings/[id]` workspace: activities grouped/filterable (drafts, published, cancelled toggle), Create Activity, Create Weekly Series (form + instance preview), activity detail page with Edit (draft), Publish/Reschedule/Cancel dialogs, conflict warning dialog with affected count + suggestions + override reason, history timeline.
- `/calendar` — own offerings (drafts distinguished) + read-only "All published (active term)" view.
- `/reports` — reports scoped to role; report detail with status actions (coordinator) or read-only (lecturer).
- `/overrides` — coordinator only in MVP (programme-scoped overrides log).
- `/workload` — aggregate overview for own offerings (coordinator: coordinated programmes).
- `/notifications`, `/profile`.

**Admin**
- `/admin/dashboard` — global term snapshot: clash pairs, overrides, open reports, workload hotspots, counts.
- `/admin/programmes`, `/admin/terms` (activate term, settings), `/admin/courses`, `/admin/offerings` (+ `/admin/offerings/[id]`: lecturers, coordinators note, enrolments), `/admin/users` (students/lecturers/coordinators/admins; create, edit, deactivate, reset password), `/admin/import` (CSV templates + student import + enrolment import with per-row results), `/admin/coordinators` (assign coordinators to programmes).
- `/admin/settings` — workload settings per term.
- `/admin/reports` — all conflict reports with reporter identity, filters, status actions.
- `/admin/overrides`, `/admin/audit`, `/admin/workload` (global overview), `/calendar` (all statuses/terms), `/offerings/[id]` (admin actions on any offering), `/notifications`, `/profile`.

UI states: loading skeletons, empty states with guidance, inline field errors, success toasts, confirmation dialogs for destructive/critical actions, clear conflict/workload warning dialogs explaining what overlaps and what to do.

### 6.2 REST API (base path `/api/v1`)

JSON in/out; authenticated via `unisync_session` cookie. Mutating requests must pass an Origin/Host check (CSRF defence). List endpoints return `{ data, page, pageSize, total }`. Errors: `{ error: { code, message, fieldErrors? } }` with appropriate HTTP status (400 validation, 401 unauthenticated, 403 forbidden, 404 not found, 409 conflict/stale version, 422 business rule, 429 throttled).

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password` |
| Profile | `PATCH /me` |
| Academic structure (ADMIN write; staff read) | `GET/POST /programmes`, `PATCH/DELETE /programmes/{id}` (deactivate); `GET/POST /terms`, `PATCH /terms/{id}`, `POST /terms/{id}/activate`; `GET/POST /courses`, `PATCH /courses/{id}`; `GET/POST /offerings`, `GET/PATCH /offerings/{id}`; `GET/POST/DELETE /offerings/{id}/lecturers`; `GET/POST/DELETE /offerings/{id}/enrollments`; `GET/POST/DELETE /programmes/{id}/coordinators`; `GET /structure/options` (lightweight dropdown data for forms) |
| Users (ADMIN) | `GET/POST /users`, `GET/PATCH /users/{id}`, `POST /users/{id}/deactivate`, `POST /users/{id}/activate`, `POST /users/{id}/reset-password` |
| Imports (ADMIN) | `POST /imports/students` (multipart CSV), `POST /imports/enrollments` (multipart CSV) → per-row results |
| Activities | `GET /offerings/{id}/activities`; `POST /activities`; `GET/PATCH/DELETE /activities/{id}`; `POST /activities/{id}/publish` `{ overrideReason? }`; `POST /activities/{id}/reschedule` `{ startAt?, endAt?, dueAt?, lecturerId?, location?, reason, overrideReason? }`; `POST /activities/{id}/cancel` `{ reason }`; `GET /activities/{id}/history`; `POST /offerings/{id}/series` (create draft series); `POST /series/{id}/publish` `{ overrideReason? }`; `POST /series/{id}/cancel` `{ fromDate, reason }` |
| Scheduling engine | `POST /activities/conflicts/check`; `POST /activities/suggest-slots` `{ offeringId, type, durationMinutes?, preferredStart?, rangeDays? }`; `POST /activities/suggest-deadline-dates` `{ offeringId, estimatedHours?, preferredDueAt?, rangeDays? }` |
| Calendar | `GET /calendar?termId=&from=&to=&view=student|mine|term&types=` |
| Workload | `GET /workload/me?termId=`; `GET /workload/overview?termId=` |
| Conflict reports | `POST /conflict-reports`; `GET /conflict-reports?status=&termId=&scope=`; `GET /conflict-reports/{id}`; `POST /conflict-reports/{id}/confirm`; `PATCH /conflict-reports/{id}/status` `{ status, resolutionNote? }` |
| Notifications | `GET /notifications?page=`; `GET /notifications/unread-count`; `POST /notifications/{id}/read`; `POST /notifications/read-all` |
| Admin/reporting | `GET /admin/dashboard?termId=`; `GET /admin/clashes?termId=`; `GET /admin/overrides?termId=`; `GET /admin/workload?termId=`; `GET/PUT /admin/settings/workload?termId=`; `GET /admin/audit?page=&action=&userId=`; `GET /admin/exports/overrides.csv?termId=` (S), `/admin/exports/reports.csv` (S), `/admin/exports/workload.csv` (S) |
| Cron | `POST /cron/reminders` (header `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret`; GET also accepted for Vercel Cron with `CRON_SECRET` Authorization header) |
| Polls (P2) | `/activities/{id}/polls`, `/polls/{id}`, `/polls/{id}/vote`, `/polls/{id}/close`, `/polls/{id}/results` |

Pagination: `page` (1-based, default 1), `pageSize` (default 20, max 100). Dates in query/body: ISO 8601 UTC timestamps for instants (`startAt`, `dueAt`); `YYYY-MM-DD` for dates and term filters.

### 6.3 Notification Channels (MVP)

- In-app notifications table + polling (`≤ 60 s`) + badge — mandatory.
- Deadline reminders via daily cron endpoint (FR-I3) — mandatory.
- Email / push / WebSocket — Phase 2.

### 6.4 External System Interfaces

None in MVP. CSV files are exchanged via upload/download. Optional free uptime monitor may call `GET /api/v1/health` (returns `{ status: 'ok' }`).

---

## 7. Non-Functional Requirements

### 7.1 Security

- NFR-S1: HTTPS only in production; session cookie `HttpOnly`, `SameSite=Lax`, `Secure` in production; token stored as SHA-256 hash server-side; session expiry 7 days; logout and password/role/status changes revoke sessions.
- NFR-S2: Server-side role + scope authorization on every page and API; ownership checks for offerings/activities; coordinator scope checks through `programme_coordinators`.
- NFR-S3: Passwords hashed with bcrypt (cost 10+); password policy enforced server-side (FR-A10); admin-reset temporary passwords force change on first login.
- NFR-S4: CSRF: SameSite=Lax cookie + Origin/Host validation on all state-changing API requests. Input validation with Zod on every endpoint; SQL via parameterized Drizzle queries only; React output escaping; no `dangerouslySetInnerHTML` with user data.
- NFR-S5: Login throttling per FR-A7 (DB-backed). Generic auth errors avoid account enumeration.
- NFR-S6: CSV uploads: size ≤ 1 MB, row limit 5,000, MIME/extension check, UTF-8 parsing, no formula execution, safe rendering of imported strings.
- NFR-S7: Security headers via `next.config.ts` (X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy; CSP added if compatible with Next inline scripts). Secrets in environment variables only (`DATABASE_URL`, `CRON_SECRET`); `.env*` git-ignored, `.env.example` committed. `poweredByHeader: false`.
- NFR-S8: Privacy by least privilege (Section 2.2 matrix): students' names visible to staff only where required for conflict resolution; reporter identity admin-only; audit trail for admin/coordinator actions.
- NFR-S9: Audit log must never contain passwords, session tokens, or full cookies.

### 7.2 Performance and Scalability

- NFR-P1: Design capacity for one faculty/programme: up to 5,000 students, 300 courses, 600 offerings, 30,000 activities per term, 200 concurrent users (free-tier hardware: Neon free DB, Vercel serverless).
- NFR-P2: p95 API latency ≤ 500 ms for CRUD/list; calendar query ≤ 1 s for a term's activities for a student; conflict check ≤ 1 s and suggestions ≤ 2 s at design capacity (typical seed dataset noticeably faster).
- NFR-P3: Conflict check + publish/reschedule in a single DB transaction; row-level serialization per term during publish to avoid double-booking race conditions (Postgres advisory xact lock keyed on term id).
- NFR-P4: Indexed access paths: activities by offering/status/start, deadlines by offering/status/due, enrolments by offering/student, notifications by user/read.
- NFR-P5: Serverless DB access uses `postgres` (postgres.js) with `prepare: false`, max 5 connections, and a cached client in development. On Vercel, use the Neon pooled connection string.

### 7.3 Usability and Accessibility

- NFR-U1: Responsive from 360 px; sidebar collapses on mobile; tables/forms usable on touch.
- NFR-U2: A lecturer can publish a non-conflicting one-off session in ≤ 4 interactions after opening the offering workspace; creating a weekly series uses one form.
- NFR-U3: Warning dialogs explain plainly: what overlaps, by how long (minutes/hours), how many students affected, and offer "View suggested alternatives" and "Override with a reason".
- NFR-U4: Colour is not the only indicator (icons/text for conflicts and workload levels); WCAG AA text contrast; visible focus states; keyboard-accessible dialogs/forms; semantic labels.
- NFR-U5: Specific error messages (e.g., "End time must be after start time", "This draft was changed by another session — reload").

### 7.4 Reliability and Availability

- NFR-R1: Free-tier availability target ~99% during evaluation; health endpoint for monitoring.
- NFR-R2: Transactions for multi-step operations (publish, series publish, reschedule, cancel, series cancel, report status change, imports). Partial writes never leave series half-published.
- NFR-R3: Daily reminder job is idempotent (unique reminder key; re-runs send only unsent due reminders).
- NFR-R4: Migrations versioned and applied with `drizzle-kit migrate`; seed script for demo data; document restore via Neon backups / `pg_dump` script.

### 7.5 Maintainability and Quality

- NFR-M1: One TypeScript codebase with clear layers: `src/app` (pages + API), `src/server` (domain services, auth, scheduling), `src/db` (schema, migrations, seed), `src/lib` (shared pure utilities), `src/components` (UI). Pure scheduling algorithms separated from DB access for unit testing.
- NFR-M2: Unit tests (Vitest) for: time utilities (Colombo conversions), overlap, affected-student computation, clash classification, workload windows/levels, session suggestion ranking, deadline suggestion ranking, week generation, report dedup logic, password/session helpers. Integration tests against a real Postgres (Docker) for services: publish/reschedule/cancel transaction + history + notifications, conflict checks, report dedup partial unique index, auth throttling. Target: all core algorithms covered + critical flows.
- NFR-M3: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass before each commit; GitHub repo with meaningful commit history. Optional GitHub Actions workflow running the same.
- NFR-M4: README with local setup (Docker, env, migrate, seed, dev), demo accounts, free deployment steps (Neon + Vercel + cron), and feature/demo walkthrough.
- NFR-M5: Consistent API error shape and domain naming across schema, services, API, UI.

### 7.6 Portability and Localisation

- NFR-L1: App runs locally with Node 22 + Docker; configuration via `.env` only.
- NFR-L2: Colombo time handling centralised in `src/lib/time.ts`; UI strings kept in JSX for MVP (Sinhala/Tamil i18n is future work).

---

## 8. Proposed Engineering Structure

### 8.1 Repository Layout

```
unisync/
├─ docs/SRS.md
├─ drizzle/                         # generated SQL migrations (+ meta)
├─ public/
├─ src/
│  ├─ app/
│  │  ├─ (auth)/login, change-password
│  │  ├─ (app)/dashboard, calendar, workload, reports, offerings/[id],
│  │  │         activities/[id], notifications, profile, overrides
│  │  ├─ (admin)/admin/{dashboard,programmes,terms,courses,offerings,users,
│  │  │         import,coordinators,settings,reports,overrides,audit,workload}
│  │  ├─ api/v1/...                 # Route handlers (REST)
│  │  ├─ api/cron/reminders/route.ts
│  │  ├─ layout.tsx, page.tsx (redirect to login/dashboard), globals.css
│  ├─ components/                   # UI primitives, dialogs, calendar, forms, badges
│  ├─ server/
│  │  ├─ auth/                      # password, sessions, guards
│  │  ├─ academic/                  # structure, users, enrolments, imports, scope
│  │  ├─ activities/                # CRUD, series generation, lifecycle, history
│  │  ├─ scheduling/                # conflict.ts, suggestions.ts, workload.ts (pure)
│  │  ├─ reports/                   # conflict reports
│  │  ├─ notifications/             # notify + reminder job
│  │  └─ admin/                     # dashboard, settings, audit, exports
│  ├─ db/
│  │  ├─ schema.ts, index.ts, migrate.ts, seed.ts
│  ├─ lib/                          # time.ts, validation schemas, cn.ts, constants.ts
│  └─ proxy.ts                      # optimistic auth redirect checks
├─ docker-compose.yml               # local Postgres 16
├─ drizzle.config.ts
├─ .env.example
└─ package.json
```

### 8.2 Key Configuration (per term, editable by ADMIN; defaults below)

| Setting | Default |
|---|---|
| `windowDays` | 7 |
| `mediumDeadlineCount` / `highDeadlineCount` | 3 / 4 |
| `mediumEffortHours` / `highEffortHours` | 20 / 30 |
| `defaultHoursAssignment` / `defaultHoursOtherDeadline` | 4 / 2 |
| `suggestRangeDays` | 14 (allowed 1–30) |
| `dayStartTime` / `dayEndTime` | 08:00 / 18:00 |
| `allowedWeekdays` | Mon–Sat (1–6) |
| Deadline reminder offsets | 3 days and 1 day before due date, 08:00 Asia/Colombo |
| Session suggestion grid | 15 minutes |

### 8.3 Reference Deployment (free tier)

- **Local:** `docker compose up -d` → Postgres 16 on `localhost:5433` (host port 5433 avoids clashing with a machine already running PostgreSQL on 5432); `.env` with `DATABASE_URL`; `npm run db:migrate`; `npm run db:seed`; `npm run dev`.
- **Production:** Neon Free (or Supabase Free) PostgreSQL project → run `drizzle-kit migrate` against it (from local machine or a protected setup step) → Vercel project importing the GitHub repo, env vars `DATABASE_URL` (pooled), `CRON_SECRET` → `vercel.json` cron `30 2 * * *` (02:30 UTC = 08:00 Asia/Colombo) calling `/api/cron/reminders`; Vercel automatically sends `Authorization: Bearer $CRON_SECRET` when `CRON_SECRET` is configured, and the endpoint rejects requests without the matching secret. Vercel Hobby allows one cron run per day, which matches the reminder job. For manual demo runs, ADMIN can trigger the same job from the admin UI (ADMIN-only button) which calls the shared service directly — no secret needed for in-app invocation. **[A]**
- **Demo credentials** (created by seed): `admin@unisync.test`, `nimal@unisync.test` (Coordinator/Lecturer), `kasun@unisync.test`, `amaya@unisync.test`, `ruwan@unisync.test` (Lecturers), `student1@unisync.test` … `student30@unisync.test` (Students); password `Password@123` for all demo accounts.

---

## 9. Release Plan

### 9.1 MVP vs Phase 2 Summary

| Area | MVP v1.0 | Phase 2 |
|---|---|---|
| Auth & roles | Email/password, DB sessions, 4 roles, admin-created accounts, forced first-login change, throttling | Forgot-password email, 2FA, programme-scoped custom roles |
| Structure | Programmes, terms, courses, offerings, lecturers, coordinators, students, enrolments, CSV import (students/enrolments), copy offerings (S) | Lecturer/activity CSV import, timetable import |
| Activities | Draft/publish/delete draft, sessions + deadlines, weekly series, reschedule/cancel with reason, conducting lecturer, history, optimistic locking | Duplicate-as-draft (S), bulk activity CSV, attachments |
| Calendar | Student/lecturer/coordinator/admin calendars, filters, views, rescheduled badge, detail + history | ICS export, Google Calendar |
| Conflicts | Student + lecturer clashes, shared-student affected list, override with reason, overrides log, clash panel, transaction safety | Room/venue clash detection |
| Suggestions | Top 5 session slots, top 5 deadline dates | Availability polls, AI preferences (future) |
| Workload | Rolling-window rules, publish/reschedule warnings, student view, overview heat table, per-term settings | Personal thresholds, advanced analytics |
| Reports | Submit, confirm, dedup, status workflow, role-scoped queue, notifications | Link report to resolution action, attachments |
| Polls | — | Full FR-H |
| Notifications | In-app + 60 s polling + daily deadline reminders cron | Email, push, WebSocket, digest |
| Analytics | Admin/coordinator/lecturer dashboards, overrides log, audit log, CSV exports (S) | Advanced charts, trends |
| Deployment | Vercel + Neon, Docker local, README, seed, CI optional | Monitoring, staging env, backups automation |

### 9.2 Suggested Delivery Milestones (solo, ~8–12 weeks part-time)

| Milestone | Scope | Done when |
|---|---|---|
| M0 — Foundation | Repo, Next.js scaffold, Tailwind theme, Drizzle schema + migration, Docker Postgres, seed script, time utils + unit tests | `db:migrate` + `db:seed` work; schema builds; tests green |
| M1 — Auth & shell | Login/logout, sessions, middleware/proxy redirects, role-based shell/nav, change-password, profile, audit basics | Demo accounts log in and land on role dashboards |
| M2 — Academic admin | Programmes, terms (+ activate), courses, offerings, lecturers, coordinators, students, users, enrolments, CSV import | Admin can set up a full term with data |
| M3 — Activities & calendar | Activity CRUD, series form + preview, publish, activity detail/history, calendars for all roles, reschedule/cancel | Lecturer schedules instances; students see calendar |
| M4 — Scheduling engine | Conflict check API, publish/reschedule warning + override + locks, suggestions (slots + deadlines), overrides log, clash panel | Overlap scenario from proposal detected + override + alternative |
| M5 — Workload | Workload settings, deadline warnings, student workload view, overview heat table | Deadline concentration scenario detected and shown |
| M6 — Reports & notifications | Conflict reports, confirmations, dedup, status workflow, notifications center + polling, reminder cron | Report flow end-to-end; reminders created |
| M7 — Dashboards, hardening & deploy | Admin/coordinator dashboards, audit log, CSV exports (S), test pass, seed polish, Vercel + Neon deploy, README | Live demo URL working with demo data |

### 9.3 Testing Strategy (MVP)

1. **Unit tests (Vitest):** overlap edges (touching, containment, identical), affected set intersections, lecturer clash, override requirement rules, suggestion ranking/grid/hours/weekday boundaries, deadline suggestion scoring, workload rolling window boundaries & levels, Colombo date/time conversions, series date generation (month ends, weekday mapping, inclusive end), reminder schedule generation, report pair ordering/dedup key, password hashing/session token hashing.
2. **Integration tests (Vitest against Docker Postgres, or service tests with transaction rollback):** publish/reschedule/cancel flows (history, override rows, notifications, reminder regeneration), series publish atomicity, report dedup partial unique index, auth throttling, scope checks (coordinator programme boundaries).
3. **API tests:** each route handler for role matrix + validation errors (can run as integration tests with direct handler calls).
4. **Manual UAT script (documented in README):** proposal Scenario 1 — IT2010 Monday 10:00–12:00 vs IT2020 Monday 11:00–13:00 (16 shared students) → warning, affected count, override, admin clash panel; Scenario 2 — 4 deadlines due Mon–Thu → workload Medium/High warnings and heat table; Scenario 3 — student report → confirmations → coordinator resolves → reporter notified; Scenario 4 — weekly series publish with a clash + override; Scenario 5 — coordinator from another programme cannot touch this programme.
5. **Seed dataset** mirrors these scenarios exactly.

### 9.4 Definition of Done for MVP

- All M requirements implemented and demonstrable using the seeded demo data.
- `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass.
- Core scheduling/workload unit tests + key integration tests pass.
- Deployed demo on Vercel + Neon over HTTPS (free tier) with demo accounts; README with setup, deployment, demo walkthrough.
- SRS updated if any deviation occurs during build; known limitations documented (no polls/push/email/room booking; single time zone; admin-managed data).

---

## 10. Decisions Log (resolved with the project owner)

| ID | Decision | Resolution |
|---|---|---|
| D-01 | Project setup | Solo project, solely free tools/services; running cost target USD 0. |
| D-02 | Technology stack | Not fixed by university → Next.js 16 + React + TypeScript + Tailwind full-stack, PostgreSQL + Drizzle ORM, REST route handlers, Vercel Hobby + Neon Free, Docker locally. Replaces the proposal's Spring Boot + separate React app; logical three-tier architecture preserved. |
| D-03 | Coordinator role | Coordinator is a lecturer with limited extra access scoped to coordinated programme(s); Admin has full access. Implemented as role `COORDINATOR` + `programme_coordinators`. |
| D-04 | Data source | No university integration possible; admin-managed data + CSV import + bundled demo seed dataset. |
| D-05 | Workload defaults | 7-day window; Medium: ≥3 deadlines or ≥20 h; High: ≥4 deadlines or ≥30 h; default effort 4 h (assignment) / 2 h (other deadline); all editable per term by Admin. |
| D-06 | Suggestion defaults | Search 14 days (max 30), working hours 08:00–18:00 Mon–Sat, 15-minute grid, top 5 results; editable per term. |
| D-07 | Room/venue clash detection | Deferred to Phase 2. MVP stores venue/location as free text only. |
| D-08 | Override policy | Conflicts/warnings are not hard blocks; publishing/rescheduling with a conflict/workload warning requires a mandatory reason, recorded per conflict pair and notified to Admin + programme coordinators. |
| D-09 | Authentication mechanism | DB-backed opaque session token in HttpOnly cookie (revocable) instead of stateless JWT + refresh-token pair; equivalent security properties, simpler for single full-stack app. |
| D-10 | Email/polls/real-time | All Phase 2; MVP uses in-app notifications with polling and a daily reminder job (manual admin trigger also available). |

Remaining non-blocking items to settle during UI design (not scope changes):

- Product colour palette/logo and name styling ("UniSync").
- Whether reminder cron runs via Vercel Cron only, or also via an external free scheduler fallback (AS-06).

---

## 11. Traceability Matrix (Proposal Objectives → Requirements)

| Proposal objective (Section 4.2) | Requirements |
|---|---|
| 1. Centralized academic calendar | FR-D1–D8, FR-B4 |
| 2. Automatic timetable conflict detection | FR-E1–E4, FR-E11–E12, BR-01–BR-03 |
| 3. Identify students affected by overlaps | FR-E2, FR-E6, FR-E10, BR-07–BR-08 |
| 4. Analyze assignment deadlines and workloads | FR-F1–F3, FR-F5–F6, BR-12–BR-17 |
| 5. Warnings for concentrated deadlines | FR-F4, FR-F6, BR-13–BR-16 |
| 6. Allow lecturers to manage/reschedule activities | FR-C1–C15 |
| 7. Alternative time slot recommendations | FR-E7–E8, Section 4.3 |
| 8. Enable students to report scheduling problems | FR-G1–G7 |
| 9. Improve communication between students, lecturers, coordinators | FR-G, FR-I, FR-H (P2), Section 2.2 permission matrix |
| 10. Notifications about changes and upcoming deadlines | FR-I1–I7, FR-F1–F4, FR-J1–J5 |

---

*End of document — UniSync SRS v1.0 (approved baseline for MVP build).*
