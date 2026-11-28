# Tasks

Status: Updated 2026-11-28 to reflect completed M1 scaffold checkpoint and revised M2 planning requirements (HR explicit team assignments, role-bound successor continuity, separated Team Lead execution progress). M2 implementation is paused pending planning review. Individual member names: `TODO - TEAM DECISION REQUIRED`.

## Milestones
| Milestone | Phase | Target |
| --- | --- | --- |
| M0 Foundation: repo, docs, rules, `.env` template verified on all 3 laptops | 6 | 2026-11-28 (complete) |
| M1 Skeleton: `client/`, `server/`, `shared/`, Prisma schema, `/api/v1/health`, auth & R1-R5/R4 scaffold tests | 7 | 2026-11-28 (checkpoint complete; builds & 7 tests passing) |
| M2 MVP complete: all P0 features integrated and passing R1-R5, HR scoping & progress tests | 8-9 | 2026-11-29 (paused pending planning review; exact cutoff hour: TODO - TEAM DECISION REQUIRED) |
| M3 Tested and polished: Vitest + Supertest suite, R4 & BOLA security review, judge `.xlsx` test | 10 | 2026-11-29 |
| M4 Deployed and demo-ready: single-origin cloud deploy + seeded synthetic demo verification | 11-12 | 2026-11-29 |

## Setup baseline (M0)
| Task | Owner | Depends on | Status |
| --- | --- | --- | --- |
| Clone repo, open in Antigravity, verify `AGENTS.md` loads | all (3 members) | repo access | done |
| Verify project skills discovered in Antigravity | all (3 members) | skills installed | done |
| Configure local `.env` from `.env.example` and verify PostgreSQL connection | all (3 members) | stack decision | open |
| Assign member names to Role A, Role B, Role C and create working branches | all (3 members) | repo access | open |

## Feature list
| ID | Feature | Priority (P0-P3) | Owner | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| F01 | Shared TypeScript contracts & Zod schemas (`shared/`) | P0 | Backend + DB | M0 | done (`shared/src/contracts.ts`) |
| F02 | PostgreSQL + Prisma schema, additive migrations & synthetic demo seed (`Internal`, `Confidential`, `HR`, `TEAM_LEAD`, `ROLE_MEMBER`) | P0 | Backend + DB | F01 | schema/migration/seed updated; run `prisma migrate deploy` + `seed` against live Postgres |
| F03 | Auth (`bcrypt` + `HttpOnly` JWT cookie: register, login, logout, `/auth/me`) + Company creation | P0 | Backend | F02 | done (`authRouter.ts`, `companiesRouter.ts`) |
| F04 | Schema-validated `.xlsx` workbook importer (`Employees`, `Work_Items`, `Dependencies`, `Decisions`, `Rules`) & Admin in-app hierarchy setup (`POST/PATCH /employees`) | P0 | Backend | F01, F02 | done (`xlsxParserService.ts`, `workspaceRouter.ts`) |
| F05 | Deterministic full-graph R1-R5 ripple engine, R4 redaction & `Confidential` `Work_Items` masking | P0 | Backend | F01, F02 | done (`rippleEngine.ts`, `redactionService.ts`) |
| F06 | MyGate-style manager-approval onboarding API (join request, pending queue, approve/reject) | P0 | Backend | F02, F03 | done (`onboardingRouter.ts`) |
| F07 | Explicit role-seat team assignments (`HR`, `TEAM_LEAD`, `ROLE_MEMBER`), successor handoff & BOLA/clearance guards | P0 | Backend | F01, F02, F05 | done (`hrWorkspaceService.ts`, `hrRouter.ts`, `PrismaWorkspaceExtensionRepository`) |
| F08 | Team Lead / delegated `TEAM_LEAD` execution progress API (`PATCH /work-items/:workId/progress` + attached on `/my-workspace` & `/work-items`) | P0 | Backend | F01, F02 | done (`workspaceRouter.ts`, `PrismaWorkspaceExtensionRepository`) |
| F09 | Shared Tailwind UI primitives, app shell & auth/onboarding screens (incl. Pending screen) | P0 | Harshul | F01 | primitives scaffolded; screens open |
| F10 | Scoped workspace views (`My Team`, `My Work` + progress controls, `My Decisions`, `Assigned Teams`) & Admin UI (Org Hierarchy Editor, Role Seats, Workbook Import) | P0 | Harshul | F03-F09 | open |
| F11 | Interactive React Flow (`@xyflow/react`) PS-02 ripple graph view & live decision authoring (`Draft`/`Approve`/`Reverse`) | P0 | Harshul | F05, F09 | open |
| F12 | Vitest + Supertest suite (R1-R5, cycles, R4 & work-item masking, company-wide role seats, delegated `TEAM_LEAD` progress, cross-company isolation, `.xlsx` validation) | P0 | Backend | F04-F08 | in-memory + parser tests passing; live Postgres suite ready (`DATABASE_URL`) |
| F13 | Single-origin cloud deploy (Render/Railway + Neon/Supabase) | P0 | Team | F03-F12 | open (M4) |
| F14 | Audit log (`audit_logs` table + `GET /audit-logs`) | P1 | Backend + DB | F05-F07 | backend + schema done (`PrismaAuditLogRepository`) |
| F15 | Downloadable clearance-filtered ripple report (CSV/JSON `GET /decisions/:id/export`) | P1/P2 | Backend + Harshul | F05, F10 | backend endpoint done; UI button open |
| F16 | What-if / Draft preview simulation (non-triggering per R1) | P2 | Role A + Role B | F05, F11 | open |

## Bug reports
File bugs in the tracker agreed by the 3-person team (GitHub Issues or `TASKS.md` rows): TODO - TEAM DECISION REQUIRED. Role C coordinates QA triage.
