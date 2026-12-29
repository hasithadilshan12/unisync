# UniSync

**Connect Courses. Prevent Conflicts. Balance Student Life.**

UniSync is a centralized, web-based academic scheduling platform for a university. Lecturers schedule lectures, labs, tutorials and assignment deadlines; UniSync checks every draft **before** it is published for timetable clashes and for assignment-deadline workload concentration, explains the problem in plain language, and suggests alternative time slots or due dates. Students see one combined timetable, report clashes they notice, and get deadline reminders. Every change after publishing is versioned, audited and notified.

This repository implements the MVP defined in [`docs/SRS.md`](docs/SRS.md) using free/open-source technology only.

**Live demo:** <https://unisync-neon.vercel.app> — hosted free on Vercel Hobby + Neon Free (Singapore region), loaded with the demo dataset below.

---

## 1. What is included

| Area | Implemented in the MVP |
| --- | --- |
| **Accounts and roles** | `STUDENT`, `LECTURER`, `COORDINATOR` (a lecturer with programme-scoped extra powers), `ADMIN`. Admin-created accounts, forced password change on first login, password reset with one-time temporary password, activate/deactivate, login throttling and lockout, session revocation. |
| **Academic structure** | Programmes, terms (one active term at a time), courses, course offerings per term, offering lecturers, student enrolments, programme coordinators. |
| **CSV import** | Students (creates accounts with one shared batch temporary password) and enrolments, with row-by-row results. Downloadable templates in `public/templates/`. |
| **Activities** | Draft → Published → Cancelled lifecycle for sessions (lecture, tutorial, lab, presentation, exam, quiz, other) and deadlines (assignment, other). Weekly recurring series support. |
| **Conflict detection** | Overlap checks for shared enrolled students, the same conducting lecturer, or both. Plain-language warning showing what overlaps, by how long, which students are affected, plus "View suggested alternatives" and a reason-required override. Warnings are not hard blocks. |
| **Alternative suggestions** | Conflict-free alternative slots ranked by closeness to the requested time (same lecturer availability, shared students, working hours, allowed weekdays, term dates, 15-minute grid, top 5). |
| **Workload balance** | Rolling-window deadlines per student (default: 7 days; Medium ≥ 3 deadlines or ≥ 20 h; High ≥ 4 or ≥ 30 h). Publishing/editing a deadline shows which students would be pushed into Medium/High, with alternative due dates. Admin-configurable per term. |
| **Rescheduling and cancellation** | Reschedule with a reason, history, notifications to affected students, version conflict protection, and suggested-slot picker. Cancel single or remaining instances of a series. |
| **Conflict reports** | Students report a clash between two published sessions of their enrolled offerings; classmates confirm the report; lecturer/coordinator/admin triage through `OPEN → UNDER_REVIEW → RESOLVED/DISMISSED`. |
| **Notifications** | In-app notifications for publishing, rescheduling, cancellation, override usage, report updates, and deadline reminders. |
| **Deadline reminders** | Idempotent reminder job (3 days and 1 day before each deadline at 08:00 Asia/Colombo). Runs via `/api/cron/reminders` (Vercel Cron or any scheduler) or `npm run cron:reminders`. |
| **Calendars and views** | Personal calendar (students/lecturers/coordinators), admin master calendar, conflict reports inbox, department workload overview (students and staff), override log (programme-scoped for coordinators), audit log, debounced search/filter/pagination. |
| **Exports** | CSV exports for overrides, conflict reports and workload. |
| **UX requirements from the SRS** | Loading skeletons, guided empty states, inline field errors, success toasts, confirmation dialogs for destructive/critical actions, responsive layout from 360 px, status chips with text/icons (colour is never the only indicator), keyboard-accessible dialogs, WCAG AA colour choices. |
| **Dark mode** | Light / dark themes with a one-click toggle in the top bar and on the sign-in / change-password screens. Follows the OS preference until the user picks a theme; the choice is saved in `localStorage` and applied before first paint (no flash). Cards, tables, modals, toasts, charts and the calendar are all themed with WCAG-AA contrast. |

### Deferred to Phase 2 (not in this codebase)

Polls for alternative slots, real-time WebSocket/push notifications, email notifications, self-service forgot-password, ICS/Google Calendar sync, room/venue clash detection (venue is free text in the MVP), self-registration and student self-enrolment, bulk CSV import of activities, and AI features.

---

## 2. Technology stack (all free)

- **Application:** Next.js 16 (App Router, React 19, TypeScript 5, Tailwind CSS 4) full-stack — pages, REST API routes (`/api/v1/*`) and cron route in one deployable app.
- **Database:** PostgreSQL 16 (`postgres:16-alpine` in Docker; Neon/Supabase free tier in production) with Drizzle ORM.
- **Validation:** Zod 4 on every request body/query.
- **Auth:** bcrypt password hashing; opaque 256-bit session tokens stored hashed (SHA-256) in the `sessions` table; `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookie.
- **Calendar UI:** FullCalendar 6 (time grid, day grid, list).
- **Tests:** Vitest.
- **Hosting:** Vercel Hobby + Neon Free (or Supabase Free) + Vercel Cron — **USD 0/month**.

---

## 3. Local setup

### Prerequisites

- Node.js 20.9+ (Node 22 recommended) and npm
- Docker Desktop (for the bundled PostgreSQL container)

### Steps

```bash
# 1. Install dependencies
npm install

# 2. Create your local environment file
#    (Windows: copy .env.example .env)
cp .env.example .env
#    Set a long random CRON_SECRET in .env

# 3. Start PostgreSQL on port 5433
docker compose up -d

# 4. Apply migrations and load the demo dataset
npm run db:migrate
npm run db:seed

# 5. Start the development server
npm run dev
```

Open <http://localhost:3000>.

> The seed script truncates and rebuilds all UniSync tables, and places the demo data **around the day you run it** (Asia/Colombo). Re-run `npm run db:seed` any time to refresh the demo dates (drafts, upcoming deadlines, the demo clash on the next Monday, etc.).

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string. Local default: `postgresql://unisync:unisync@localhost:5433/unisync`. For Neon/Supabase use the pooled connection string with `?sslmode=require`. |
| `CRON_SECRET` | Yes (for cron) | Shared secret checked by `/api/cron/reminders` (`Authorization: Bearer <secret>` or `x-cron-secret` header). |
| `ALLOW_PROD_SEED` | No | The seed script refuses to run with `NODE_ENV=production` unless this is `true`. Use only when you intentionally want demo data on a deployed database. |

---

## 4. Demo accounts

All demo accounts use the password **`Password@123`** (they are not forced to change it).

| Role | Email | Notes |
| --- | --- | --- |
| Admin | `admin@unisync.test` | Full access: structure, users, rules, all offerings, audit, exports. |
| Coordinator (also a lecturer) | `nimal@unisync.test` | Coordinates `BSIT`; teaches IT2010. Sees programme-scoped overrides and conflict reports. |
| Lecturer | `kasun@unisync.test` | Teaches IT2020 (Database Systems). |
| Lecturer | `amaya@unisync.test` | Teaches IT2030 (Software Engineering). |
| Lecturer | `ruwan@unisync.test` | Teaches IT2040 (Computer Networks). |
| Students | `student1@unisync.test` … `student30@unisync.test` | 30 students with varied enrolments (76 enrolments in total). |

The seeded active term is **2026 Semester 1** (programme `BSIT`), with 4 offerings (`IT2010`, `IT2020`, `IT2030`, `IT2040`).

### What the seed sets up for a demo

- **The proposal's clash scenario:** IT2010 lecture Mon 10:00–12:00 vs IT2020 lecture Mon 11:00–13:00, sharing 16 students. A published override exists for an additional IT2020 revision tutorial placed against IT2010 using the override-and-reason flow.
- **A harmless overlap:** IT2030 vs IT2040 on Wednesday with different lecturers and no shared students — no conflict is raised.
- **Drafts ready to publish:** IT2020 "Tutorial 1" on the next Monday 10:30–11:30 (conflicts with IT2010 and IT2020 students) and IT2030 "Guest Lecture: Agile in Industry".
- **Upcoming deadlines:** arranged across the next two weeks so the workload view shows Medium and High concentration for some student groups, and the next-Monday deadline is High for students 1–15.
- **A student conflict report** (by `student10@unisync.test`, confirmed by three classmates) on the next-Monday IT2010 vs IT2020 clash, plus notifications and audit history.

### Suggested walkthrough

1. **Lecturer (conflict warning + override):** sign in as `kasun@unisync.test` → *Offerings* → IT2020 → open the draft "Tutorial 1" → *Publish*. The warning dialog explains the overlap, affected students and shared duration; choose *View suggested alternatives* to pick a clear slot, or enter a reason to override. Notifications are sent to affected students, the admin and coordinators.
2. **Lecturer (deadline workload warning):** create or edit an assignment deadline due next week and try to publish; the workload warning lists students who would reach Medium/High, with suggested alternative due dates.
3. **Student:** sign in as `student10@unisync.test` → dashboard shows the clash warning and workload level → *Timetable* shows the combined calendar → *Reports* shows the seeded report → *Workload* shows the rolling-window and week-by-week view with deadlines and contact hours. Sign in as `student11@unisync.test` (same clash) and use the *Confirm* action on the open report.
4. **Coordinator:** sign in as `nimal@unisync.test` → *Overrides* shows only `BSIT` overrides; *Conflict reports* lists programme reports and allows status updates with a resolution note.
5. **Admin:** sign in as `admin@unisync.test` → dashboard highlights active clashes and workload alerts → *CSV import* uploads students/enrolments (templates provided) → *Users* creates/resets accounts and shows temporary passwords once → *Coordinators* assigns coordinators to programmes → *Workload rules* edits thresholds per term with validation → *Audit log* filters by text, action, entity type and date range. The reminder job can be triggered with `POST /api/v1/admin/reminders/run` (admin session) or the cron endpoint.

---

## 5. Testing and quality checks

```bash
npm run typecheck   # TypeScript, no emit
npm run lint        # ESLint (Next.js core-web-vitals + TypeScript rules)
npm test            # Vitest unit tests
npm run build       # Production build
npm run audit:ui    # Responsive + console-error sweep in headless Chrome (dev server running)
```

`npm run audit:ui` (source: `scripts/ui-audit.mjs`) signs in as each demo role and visits every page at 360, 390, 768 and 1440 px. It fails loudly on horizontal overflow, non-200 pages or console errors, and writes screenshots for phone widths. Useful environment switches: `ROLES=admin,student`, `VIEWPORTS=360x740,1440x900`, `COLOR_SCHEME=dark`, `FORCE_SHOTS=1`, `OUT_DIR=<folder>`. It uses the locally installed Chrome via `playwright-core` (set `BROWSER_CHANNEL=msedge` for Edge).

The unit test suite (`src/**/*.test.ts`) covers the pure decision logic that the SRS requires to be reliable:

| File | Covers |
| --- | --- |
| `src/lib/time.test.ts` | Asia/Colombo (+05:30) conversions, overlap half-open intervals, week/date arithmetic, formatting. |
| `src/server/scheduling/conflict.test.ts` | Student/lecturer/both clash classification, shared-student intersection, preview limits, same-offering handling. |
| `src/server/scheduling/workload.test.ts` | Threshold boundaries, rolling windows, per-student deadline impact, term weeks, student workload weeks. |
| `src/server/scheduling/suggestions.test.ts` | Slot candidate generation (working hours, weekdays, term dates, grid, past times), ranking, deadline-date candidates, deadline impact. |
| `src/server/notifications/reminders.test.ts` | Reminder timing (3 days / 1 day before at 08:00 Colombo), password policy and bcrypt hashing. |
| `src/lib/csv.test.ts` | RFC 4180 parsing, BOM/CRLF, physical line numbers, header normalisation, CSV injection protection. |
| `src/lib/datetime-input.test.ts` | Form-input ↔ UTC conversions, time arithmetic. |
| `src/lib/validation.test.ts` | Zod schemas: login, passwords, override reasons, series, reports, workload rules, enrolment. |
| `src/server/http.test.ts` | API error envelope, Zod error mapping, JSON parsing, same-origin CSRF checks. |

Manual acceptance checks are described by FR ID in [`docs/SRS.md`](docs/SRS.md); the walkthrough above exercises the main flows. The database seed provides deterministic data for them.

---

## 6. Project structure

```text
src/
  app/
    (app)/                 Authenticated pages (shared app shell)
      dashboard/           Role-aware dashboard (admin dashboard lives at /admin/dashboard)
      calendar/            Combined personal timetable (FullCalendar)
      offerings/           Offering list and workspace (activities, publish/reschedule/cancel, members)
      workload/            Student workload and staff teaching workload
      reports/             Student conflict reports (list, create, confirm, detail)
      notifications/       Notification centre
      profile/             Profile, change password
      overrides/           Coordinator override log (programme-scoped)
      admin/               Admin-only pages: programmes, terms, courses, offerings, users,
                           CSV import, coordinators, reports, overrides, workload rules,
                           audit log, department workload (protected by admin/layout.tsx)
    login/, change-password/
    api/v1/                REST API route handlers (see docs/SRS.md §6.2)
    api/cron/reminders/    Cron endpoint used by vercel.json
  components/              Shared UI primitives, toast system, app shell, theme toggle, providers
  db/                      Drizzle schema, migrations, seed
  lib/                     Client-safe helpers: time, validation schemas, CSV, API client, theme, constants
  server/                  Server-only domain logic
    academic/              Structure + offering membership services
    activities/            Activity lifecycle, conflict + workload checks, reschedule/cancel
    scheduling/            PURE rule engines: conflict.ts, workload.ts, suggestions.ts (+ tests)
    reports/               Conflict report service
    notifications/         Notification fan-out and deadline reminder job
    users/ auth/ admin/ imports/ workload/ calendar/ dashboard/ audit.ts
  scripts/cron-reminders.ts
  test/                    Vitest setup and server-only stub
docs/SRS.md                Software Requirements Specification (authoritative reference)
drizzle/                   SQL migrations generated by drizzle-kit
public/templates/          CSV templates for students and enrolments
scripts/ui-audit.mjs       Responsive / console-error sweep used by `npm run audit:ui`
docker-compose.yml         PostgreSQL 16 on host port 5433
vercel.json                Daily cron schedule for deadline reminders
```

---

## 7. Key design decisions

- **Warnings, not hard blocks.** Lecturers can publish or reschedule despite a conflict or workload warning, but only by supplying an override reason (≥ 3 characters). The reason is stored per conflicting pair (or once for a workload warning) in `conflict_overrides`, included in the audit log, and notifies admins and coordinators (excluding the actor).
- **Two distinct clash sources.** Sessions conflict when they overlap **and** either share at least one enrolled student (including two activities of the same offering) or have the same conducting lecturer. Overlaps with no shared students and different lecturers (e.g., two different subjects in different rooms) are not flagged because the system has no room data in the MVP; that is the deferred room/venue clash feature.
- **Workload is student-centric.** Each student's enrolled PUBLISHED offerings define their deadline set. Thresholds apply to rolling windows of `windowDays` Colombo days; publishing a deadline is checked against all enrolled students and every window that contains the candidate due date. Effort hours default to 4 h for assignments and 2 h for other deadlines (editable per activity). Admins can change every rule per term; defaults can be restored.
- **Time.** All instants are stored as UTC `timestamptz`. Input, display and calendar rules use Asia/Colombo (UTC+05:30, no DST) through pure helpers in `src/lib/time.ts`. Intervals are half-open, so back-to-back sessions (10:00–12:00 and 12:00–14:00) do not clash.
- **Authorization.** `proxy.ts` guards page routes; each API route resolves the session from the database (`requireUser`), and services enforce role/scope rules. Coordinators may reschedule/cancel activities in offerings of programmes they coordinate and view programme-scoped overrides/reports; they cannot manage offerings, structure, users or settings. Only the assigned lecturer (in the active term) or an admin can create/edit/publish drafts; admins can do everything.
- **Series.** Weekly series create one DRAFT activity per matching weekday instance. Publishing a series publishes every remaining draft instance atomically, returning `422 OVERRIDE_REQUIRED` with a per-instance conflict/workload summary if any instance needs an override. Cancelling a series cancels instances from a chosen date onward.
- **Concurrency.** Publishing is serialized per term with a PostgreSQL advisory lock, and activity edits carry a `version` to detect conflicting concurrent edits.
- **Sessions.** Opaque 256-bit random tokens; only SHA-256 hashes are stored. Sessions expire after 7 days and are revoked on logout, password change/reset, role change or deactivation. Admin-created/reset accounts receive a one-time temporary password (shown once) and must change it before using the app.
- **Security.** bcrypt (cost 10), equalised timing for unknown emails, 5 failed attempts → 15-minute lockout, same-origin check on every mutating cookie-authenticated request, security headers in `next.config.ts`, no third-party trackers or paid services.

---

## 8. Deploying for free (Neon + Vercel)

1. **Database — Neon Free** (or Supabase Free):
   - Create a project and copy the **pooled** connection string (it includes `sslmode=require`).
   - From your machine, apply migrations once against it:
     ```bash
     DATABASE_URL="postgresql://...neon.tech/unisync?sslmode=require" npm run db:migrate
     # Optional: load demo data on the hosted database
     DATABASE_URL="postgresql://...neon.tech/unisync?sslmode=require" ALLOW_PROD_SEED=true npm run db:seed
     ```
     (Use PowerShell `$env:DATABASE_URL="..."` syntax on Windows; do not commit the URL.)
2. **Push the repository to GitHub.**
3. **Vercel Hobby:** *Add New Project* → import the repo. Framework preset: Next.js. Build command: `npm run build` (default). No change to install command.
4. **Region:** `vercel.json` pins functions to `sin1` (Singapore) and the demo database lives in Neon's `aws-ap-southeast-1`. Keep both in the same region — otherwise every database round-trip crosses an ocean and pages take several seconds to load. If you create your Neon project elsewhere, change `regions` in `vercel.json` to match.
5. **Environment variables in Vercel:**
   - `DATABASE_URL` — the Neon pooled URL
   - `CRON_SECRET` — a long random string (for example `openssl rand -hex 32` or a password-generator output)
6. **Deploy.** `vercel.json` registers a Vercel Cron job that calls `GET /api/cron/reminders` daily at `02:30 UTC` (08:00 Asia/Colombo). On Hobby, Vercel automatically sends `Authorization: Bearer <CRON_SECRET>` when a `CRON_SECRET` environment variable exists. Only one cron per day is scheduled, which fits Hobby limits.
7. **Verify:** open the app, sign in as admin (after seeding), and check `/api/v1/health` — it runs a real database query and returns `200 {"status":"ok","db":"up"}` (or `503` if the database is unreachable). Trigger the reminder job manually if needed:
   ```bash
   curl -H "Authorization: Bearer <CRON_SECRET>" https://<your-app>.vercel.app/api/cron/reminders
   ```
   or use the admin reminder action in the app.

The reminder job is idempotent: running it more than once a day does not create duplicate reminders or notifications.

---

## 9. Useful scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start the development server. |
| `npm run build` / `npm start` | Production build and server. |
| `npm run lint` / `npm run typecheck` | Static quality checks. |
| `npm test` | Run Vitest unit tests. |
| `npm run db:generate` | Generate a migration from schema changes. |
| `npm run db:migrate` | Apply pending migrations. |
| `npm run db:push` | Push schema directly (prototyping only). |
| `npm run db:seed` | Reset and load the demo dataset (refuses production without `ALLOW_PROD_SEED=true`). |
| `npm run db:studio` | Drizzle Studio. |
| `npm run cron:reminders` | Run the reminder job locally against `DATABASE_URL`. |
| `npm run audit:ui` | Headless-Chrome sweep of all pages/roles at phone → desktop widths (dev server must be running). |

---

## 10. Troubleshooting

- **Docker database port:** the compose file maps PostgreSQL to host port **5433** so it does not clash with a locally installed PostgreSQL on 5432. `DATABASE_URL` in `.env.example` matches this.
- **`DATABASE_URL is not set`:** copy `.env.example` to `.env` and set the values.
- **Empty pages / 401s after changing roles:** sessions are revoked on role or password changes by design; sign in again.
- **Cron endpoint returns 401:** ensure `CRON_SECRET` is set in the environment and the request sends `Authorization: Bearer <secret>` or `x-cron-secret: <secret>`.
- **Seed dates look old:** re-run `npm run db:seed` to regenerate the demo timeline around today.
