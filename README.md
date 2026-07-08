# EUI App

**A learning and career platform built by EUI, for EUI.**

A university-owned platform to succeed Canvas: the parity layer covers
everything the university uses an LMS for, and the innovation layer adds
hardware-free verified attendance, accreditation automation, exam integrity
without surveillance, cross-course deadline management, an AI academic advisor
grounded in university regulations, and a career engine connecting courses to
the live job market.

📄 [Full proposal](docs/proposal.md) · 🏗 [Architecture](docs/architecture.md) · 🗺 [Roadmap](docs/roadmap.md)

## What's here now

The Phase 1 **parity-core walking skeleton** — real, tested, runnable:

| | |
|---|---|
| `apps/api` | Fastify + Drizzle + PostgreSQL API: university-email auth, courses, enrollments, announcements, materials, assignments, submissions, grading, learning-outcome tagging, unified calendar |
| `apps/web` | React SPA: login, dashboard, course pages — fully bilingual Arabic/English with RTL |
| `packages/shared` | zod contracts shared by server and every client |
| `docs/` | proposal, architecture decisions, phased roadmap |

## Quickstart

Requires Node 20+ and PostgreSQL 16 (or Docker).

```bash
docker compose up -d db
cp .env.example .env
npm install
npm run db:push && npm run db:seed
npm run dev:api     # http://localhost:3001
npm run dev:web     # http://localhost:5173
```

Log in with a demo account (password `EuiDemo2026!`):

- `dr.ahmed@eui.edu.eg` — professor (instructor of the seeded CSE241 course)
- `seif@eui.edu.eg`, `hares@eui.edu.eg` — students

## Development

```bash
npm run typecheck   # all workspaces
npm test            # unit + integration (integration needs DATABASE_URL)
npm run build       # web production build
```

CI runs typecheck, the full test suite against Postgres 16, and the builds on
every push.

---

*Prepared by Seif El Zeiny, Mohamed Hares, and Ahmed Adel — graduates of the
Egypt University of Informatics.*
