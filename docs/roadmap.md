# Roadmap

Maps the proposal's phases (§11) to concrete engineering milestones. Each phase
ends with a decision point; nothing in a later phase is assumed by an earlier one.

## Phase 0 — Requirements (≈6 weeks) — *in progress*

The proposal is explicit: no production code before the requirements study.
What exists in this repository is the walking skeleton that makes the study
concrete — something stakeholders can click, not a slide.

- [x] Monorepo, CI, shared contracts package
- [x] Parity-core data model (users, courses, enrollments, materials,
      announcements, assignments, submissions, outcomes, events)
- [x] Auth with university-email restriction; per-course authorization
- [x] Working vertical slice: announcements, assignments, grading, calendar
- [x] Bilingual UI with RTL
- [ ] Stakeholder interviews (students, professors/TAs, registrar, QA unit, IT)
- [ ] Requirements specification signed by faculty sponsor
- [ ] Feasibility & cost study (side by side with real Canvas invoices)
- [ ] IP assignment agreement signed
- [ ] SIS integration plan agreed with IT
- [ ] Security plan; threat model for attendance & exams

## Phase 1 — Pilot core (one semester)

Parity scoped to what the pilot courses actually use, plus attendance.

- [x] Quizzes: question banks (MCQ, multi-select, true/false, short answer),
      timed attempts with open/close windows, deterministic auto-marking,
      answer keys that never leave the server
- [x] Gradebook: per-course category weighting, instructor matrix,
      student-facing view, CSV export
- [x] File storage for materials: authenticated upload/download behind
      enrollment, local-disk implementation behind a storage interface
      (university object storage swaps in during Phase 0's IT review)
- [x] Canvas content import tool: professors upload a course export (.imscc)
      and files, pages, assignments, and announcements are recreated, with an
      honest report of anything skipped (quizzes are rebuilt in the quiz
      builder). Built against the Common Cartridge structure — validate with
      a real EUI Canvas export early in the pilot
- [x] Offline mode: installable PWA, precached app shell, network-first API
      cache — dashboard, deadlines, and visited course pages readable with
      no connection
- [x] Notifications: in-app bell with unread count, generated on
      announcements, new assignments, quizzes, and grades; email mirror
      behind a mailer interface (activates when IT provides an SMTP relay,
      silent no-op until then)
- [x] Proof-of-Presence, server side + manual fallback: attendance sessions
      with rotating signed codes (HMAC, 15s window, previous-window skew
      tolerance), check-in verification, live roster, per-student rates.
      The web fallback (code shown in the hall, typed by students) already
      beats the paper sheet
- [ ] Proof-of-Presence native companion app: BLE broadcast/scan replaces
      manual entry, peer witnessing, device attestation, random on-device
      biometric prompts — verifies against the same server sessions
- [ ] Independent security assessment before any production data

## Phase 2 — Institution layer (second semester)

- [x] Accreditation Autopilot, first cut: outcomes editor, outcome tagging on
      assignments AND quizzes at creation time, on-demand course report —
      per-outcome attainment (graded work, 60% threshold), assessment
      mapping, grade distribution, printable. Exact NAQAAE template
      alignment happens with the QA unit as planned
- [x] Exam Integrity Engine, first cut: per-student exam variation (question
      order, option order, and optional bank subsets fixed per attempt;
      answers translated to canonical form before marking) plus post-hoc
      answer-pattern analysis that flags pairs by identical WRONG answers —
      for human review, never automatic accusation. Adaptive difficulty and
      calibrated question banks are the next layer
- [x] Academic Air-Traffic Control, first cut: cross-course deadline
      collision detection (48h clusters over assignments, quizzes, and
      exams, weighted by shared students), role-scoped — professors see
      collisions touching their courses across every course their students
      take, students see their own clashes. Suggested reschedules and
      advance notifications are the natural next layer
- [ ] AI Academic Advisor (bylaws-grounded, cites sources, abstains otherwise)
- [x] Early-warning signals, first cut: transparent named rules over missed
      and late submissions, attendance rate, quiz average and trajectory,
      and the weighted total — evidence attached, flagged to course staff
      for human follow-up, never automatic action. Scheduled advisor
      notifications are the next layer
- [ ] Pilot widens to a full department

## Phase 3 — Career layer (third semester)

- [x] Skill Graph, first cut: per-student competency map computed from
      graded, outcome-tagged coursework — attainment per outcome with the
      evidence attached, demonstrated at >=60%; student-facing /skills page.
      University-signed export for employers is the next layer
- [ ] Career GPS: market X-ray, personal GPS, job-posting fit reports
- [ ] Real-work engine (legal structure scoped in Phase 0)
- [ ] Interview Studio
- [ ] Smart Timetabling + Registration Assistant (needs SIS integration)
- [ ] Final evaluation report; evidence-based rollout decision

## Success metrics (proposal §12)

Agreed before the pilot starts, reported whatever they say: attendance capture
< 30s, measured reduction in grading/accreditation hours, course files in
minutes, advisor answers cited and verified, median page load < 1s on campus,
offline-usable core, satisfaction surveys, independent security assessment with
no unresolved critical findings.
