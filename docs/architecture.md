# Architecture

This document describes what is actually built so far and the decisions behind it.
It corresponds to the parity layer (proposal §4) and the groundwork for the
innovation layer (proposal §5). Technology follows the proposal's constraint (§8):
a TypeScript web application, PostgreSQL, and infrastructure the university controls.

## Repository layout

```
apps/
  api/          Fastify HTTP API (TypeScript, ESM)
    src/db/     Drizzle ORM schema, client, seed
    src/routes/ auth, courses, announcements, materials, assignments, calendar
    src/lib/    enrollment/permission helpers
    test/       unit + integration suites (vitest)
  web/          React SPA (Vite, TypeScript)
    src/pages/  Login, Dashboard, Course
    src/i18n.tsx  Arabic/English with full RTL flip
packages/
  shared/       zod schemas + types shared by API and all clients
docs/           proposal, architecture, roadmap
.github/        CI: typecheck, tests against Postgres 16, builds
```

## Key decisions

**Monorepo with a shared contracts package.** The API validates every request
body against zod schemas in `@eui/shared`; the web app imports the same schemas'
inferred types. The native attendance companion app (proposal §5.1) will consume
the same package, so client and server can't drift apart.

**Fastify + Drizzle + PostgreSQL.** Small, fast, typed end to end. Drizzle keeps
the schema in TypeScript and generates migrations (`npm run db:push` for dev;
generated SQL migrations before production). No ORM magic that hides queries —
performance targets in proposal §12 (sub-second page loads) start at the query layer.

**JWT auth, university-email registration.** Registration is limited to the
configured domain (`ALLOWED_EMAIL_DOMAIN`, default `eui.edu.eg`). Registration
always creates a `student`; elevation to professor/coordinator/admin is an
administrative action, never self-service. Passwords are bcrypt-hashed; login
compares against a constant hash for unknown emails so timing doesn't leak
which accounts exist.

**Authorization is per-course, not global.** A user's global role says what they
can create (only teaching staff create courses); everything inside a course is
gated by the `enrollments` row: `instructor`/`ta` author content, only the
`instructor` grades, and non-enrolled users get 403 on all course content.

**Learning outcomes attach at creation time.** Assignments carry outcome tags
from the moment they are created (`learning_outcomes`, `assignment_outcomes`).
This is deliberate groundwork for Accreditation Autopilot (§5.3): NAQAAE
attainment reports become a query, not an archaeology project.

**The unified calendar is one aggregate.** `/api/calendar` merges course events
and assignment deadlines across all of a user's enrollments. Academic
Air-Traffic Control (§5.4) is a analysis layer on top of exactly this aggregate —
the data shape is already right.

**Bilingual by construction.** Every UI string lives in both `en` and `ar` maps;
the `Messages` type makes a missing translation a compile error. Switching to
Arabic flips `document.dir` to `rtl` — layout uses logical CSS properties so the
whole interface mirrors correctly.

**Files live behind a storage interface.** Uploads stream to `FileStorage`
(local disk in the pilot, `STORAGE_DIR`); downloads stream back through an
authenticated route that checks enrollment first — files are never publicly
addressable. Swapping in university-controlled object storage is one new
implementation of the same interface, an IT-department decision per §8.

**Offline is a cache layer, not a rewrite.** The web app is an installable PWA:
the app shell is precached, and GET `/api` responses are cached network-first
with a 4-second timeout, so everything a student has already seen — dashboard,
deadlines, course pages — stays readable on the metro (§2.3). Writes still
require a connection; offline queueing of submissions is future work.

**Attendance is a signed-code protocol.** Starting a lecture creates a session
with a server-held secret; the displayed 6-digit code is HMAC(secret, time
window) rotating every 15 seconds, verified with one window of skew tolerance
and timing-safe comparison. The secret never leaves the server, so a student
client can never predict codes. The web flow (code on the projector, typed on
phones) is the pilot fallback; the native companion app (§5.1) will broadcast
and confirm the same codes over BLE with witnessing, attestation, and biometric
prompts — against these same sessions and records.

## What is deliberately NOT here yet

- **Proof-of-Presence native layers** — BLE broadcast, peer witnessing, device
  attestation, and biometric prompts need the native companion app (proposal
  §3, §5.1); the server-side sessions above are its backend, already live.
- **Anything AI** — advising, question generation, early-warning signals all
  come after the parity layer earns trust (proposal §7), and all human-in-the-loop.

## Running locally

```bash
docker compose up -d db        # or any Postgres 16 with .env's DATABASE_URL
cp .env.example .env
npm install
npm run db:push                # apply schema
npm run db:seed                # demo course + 3 demo accounts
npm run dev:api                # http://localhost:3001
npm run dev:web                # http://localhost:5173 (proxies /api)
```

Demo logins (password `EuiDemo2026!`): `dr.ahmed@eui.edu.eg` (professor),
`seif@eui.edu.eg`, `hares@eui.edu.eg` (students).

## Testing

`npm test` runs both suites. Unit tests always run; the integration suite
(`apps/api/test/api.test.ts`) exercises the full parity flow — register → create
course → join → announce → assign → submit → grade → calendar — through real
HTTP handlers against real Postgres, and skips itself when `DATABASE_URL` is
unset. CI runs everything against a Postgres 16 service on every push.
