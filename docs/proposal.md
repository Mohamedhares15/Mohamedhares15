# EUI App — Proposal


A learning and career platform built by EUI, for EUI

A proposal to design, build, and pilot a university-owned platform to succeed Canvas

**Prepared by:** Seif El Zeiny, Mohamed Hares, and Ahmed Adel, Graduates of Egypt University of Informatics

**Submitted to:** Office of the President, Egypt University of Informatics

**Date:** July 2026


## 1. Executive Summary

We are recent graduates of EUI, and for years, like every student and professor here, we spent part of almost every day inside Canvas. This proposal comes directly out of that experience. Canvas does its basic job, but it was built as a generic global product. It is licensed in foreign currency, it knows nothing about NAQAAE accreditation, it has no real answer for lecture attendance, it cannot warn anyone that a student is quietly drifting toward failure, it leaves advising to a handful of overloaded humans, and it cannot show a student sitting in a Tuesday morning lecture why that lecture matters for the career they are trying to build.

We are proposing to design and build, under university supervision, a platform that covers what Canvas does today and adds a set of capabilities that, to the best of our research, no platform on the market offers together: hardware-free verified attendance, automated accreditation reporting, exam integrity without invasive proctoring, coordinated deadline management across courses, an AI academic advisor grounded in the university's own regulations, and a career engine that connects every course to the live job market and to real paid work for students. The university would own the platform, the source code, and the data outright.

What we are asking for at this stage is not a budget. We are asking for four things:

- approval to proceed with a supervised pilot: one or two volunteer courses running the platform for one semester, alongside Canvas;
- a faculty sponsor to supervise the work and review the engineering;
- introductions to the IT department, the registrar’s office, and the quality assurance unit for the requirements phase;
- one or two volunteer professors willing to run their courses in the pilot next semester.
The rest of this document explains the problems as we have lived them, the solution we want to build, how it compares with what already exists, the engineering process we will follow, what it costs and how we expect to be engaged, and how we will judge honestly whether it worked.


## 2. The Problems We Live With Today

We want to start with the weaknesses, because everything else in this proposal is an answer to something on this list. None of these points are theoretical; they are things students and faculty at EUI deal with every week.


### 2.1 We rent our platform instead of owning it

Canvas is licensed per user, in US dollars, on terms the university renegotiates on the vendor's schedule. Every pound spent on it is rent. When the contract ends, EUI is left with nothing: no code, no infrastructure, and data that has to be migrated out of a system hosted abroad. For a university whose entire identity is informatics, this is also a strange message to send about what we are capable of building ourselves.


### 2.2 The experience is slow and dated

Page loads are sluggish, the interface has barely changed in years, and the mobile app is noticeably weaker than the website even though most students check grades, deadlines, and announcements from their phones. Small daily frictions add up: a slow platform is a platform people avoid, and a platform people avoid stops being a source of truth.


### 2.3 It assumes an internet connection we do not always have

Canvas is built for environments with stable, fast connectivity. That is not always the reality for a student on the metro, in a family home with weak Wi-Fi, or on campus during peak hours. When the connection drops, studying stops. There is no meaningful offline mode: no way to have materials, recorded lectures, and deadlines available on the phone regardless of signal.


### 2.4 It is a global product that does not know Egypt

Arabic support is an afterthought rather than a first-class feature. More importantly, Canvas has no concept of Egyptian accreditation requirements. NAQAAE reporting, course specification files, and learning outcome documentation are simply outside its world, which pushes all of that work onto staff, by hand, every cycle.


### 2.5 Attendance is still pen and paper

In 2026, attendance at most lectures is either a paper sheet passed around the hall or a roll call that eats five to ten minutes of teaching time. Paper sheets get signed for absent friends; everyone knows this. The alternatives on the market involve installing cameras or biometric gates, which are expensive, invasive, and unpopular. Canvas itself offers nothing here beyond a manual checkbox.


### 2.6 Accreditation reporting is done by hand

Every accreditation cycle, staff spend weeks assembling course files, mapping assessments to learning outcomes, and compiling statistics that already exist somewhere in the LMS but cannot be extracted in the required format. This is skilled people doing copy-paste work, and it happens again from scratch the next cycle.


### 2.7 Exam integrity is a choice between trust and surveillance

For online or computer-based assessment, the current options are to trust students completely or to adopt proctoring tools that film students in their homes. The first is unfair to honest students; the second raises privacy problems and still gets fooled. Meanwhile, every student in a hall receiving the identical question paper makes collusion trivially easy.


### 2.8 Deadlines collide because no one can see across courses

Four professors, acting reasonably and independently, routinely schedule major deadlines and midterms in the same week, because no tool shows any of them the combined load on a cohort. Students absorb the collision. The predictable result is all-nighters, dropped quality, and grades that measure exhaustion rather than understanding.


### 2.9 Nobody is warned before a student fails

By the time a failing grade appears, the story is over. The early signals were all there weeks before: submissions arriving later and later, logins thinning out, quiz scores sliding. Canvas stores all of this data and does nothing with it. Advisors find out at the end of the semester, when the only thing left to do is process the failure.


### 2.10 Advising runs on a few overloaded humans

Every registration period, a small number of advisors and teaching assistants absorb thousands of near-identical questions about prerequisites, bylaws, and study plans. Students wait days for answers that already exist in a regulation document somewhere, and the quality of the answer depends on who happens to reply. This is nobody's personal failure; it is a scaling problem, and it will not be solved by hiring.


### 2.11 Students cannot see the point

This is the deepest problem and the least discussed. A large share of disengagement is not laziness; it is that a student genuinely cannot see the line between this week's lecture and any future they care about. “Why am I taking this course?” is usually a sincere question, and today nothing in our tooling even tries to answer it.


## 3. What We Propose to Build

One platform, the **EUI App**, delivered as a fast, bilingual Arabic/English web application that also installs on phones and works offline. It has two layers. The **parity layer** covers everything the university actually uses Canvas for, so that nothing is lost in a transition. The **innovation layer** adds eight capabilities aimed squarely at the problems in Section 2, several of which do not exist in any platform on the market. One honest technical note belongs here rather than in fine print: the Proof-of-Presence attendance feature in Section 5.1 needs capabilities that web applications are not permitted to use, such as background Bluetooth, on-device biometrics, and device integrity checks, so that one feature is delivered through a lightweight native companion app. Everything else in this proposal runs in the web application.

The final output of this project, at the end of the phases described in Section 11, is: a production deployment of the platform running on infrastructure the university controls; the complete, documented source code owned by EUI; administrator, faculty, and student documentation; the results and data of a semester-long pilot; and an independent security assessment report.


## 4. The Parity Layer: What Canvas Does, Done Properly

These are the fundamentals. They are not the exciting part of the proposal, but they are the ground everything else stands on, and each one will be measured against a simple bar: at least as capable as Canvas, and faster.

- Courses and content: course spaces with materials, files, recorded lectures, and modules, downloadable for offline study;
- Assignments: creation, submission, deadlines, late policies, rubrics, and plagiarism-aware workflows;
- Grading: a full gradebook with weighting schemes, curves, exports, and a clear student-facing view;
- Quizzes and exams: question banks, timed quizzes, multiple question types, and automatic marking where appropriate;
- Communication: announcements, course discussions, and direct messaging, with notifications by email, in-app, and optionally WhatsApp, which is where students actually live;
- Calendar: a unified calendar of lectures, deadlines, and exams across all of a student's courses;
- People and roles: roles and permissions for students, teaching assistants, professors, coordinators, and administrators, mapped to how EUI actually works;
- Bilingual by design: full Arabic and English interfaces, right-to-left done properly, not bolted on.

## 5. The Innovation Layer

Each capability below is presented the same way: the problem it answers, how it works in plain language, and who benefits. We have kept the engineering detail out of this document; full technical designs exist and can be presented separately.


### 5.1 Proof-of-Presence: verified attendance with no hardware at all

Answers problem 2.5. The insight is that the hardware is already in the room: everyone's phone. When the professor taps “start lecture,” their own phone becomes the anchor of the session and begins broadcasting a short cryptographic code that changes every few seconds, over Bluetooth and an inaudible audio tone from the hall speakers. Students' phones, sitting in their pockets, pick it up and reply with a signed confirmation. No queue, no tapping cards, no cameras.

Cheating is made expensive in layers. The code expires faster than it can be forwarded to a friend outside the hall. Phones cryptographically witness which other phones are physically near them, so faking presence would require half the room to conspire. The app verifies it is running on a real, unmodified device. And at random moments during the lecture, a few students receive a silent prompt to touch their fingerprint sensor, which defeats the classic trick of leaving your phone with a friend, because the friend's finger cannot unlock it. Biometrics never leave the student's own device, nothing is recorded, and no location tracking is involved. Proximity-based attendance has been explored in research and in commercial products, but to the best of our research this specific combination of protections has no deployed equivalent in any university; whether any of it merits formal protection is a question the university can assess during Phase 0, and we make no stronger claim than that. As noted in Section 3, this is the one feature delivered through the native companion app rather than the web application, because it depends on background Bluetooth, device integrity checks, and on-device biometrics that browsers do not expose.


### 5.2 Exam Integrity Engine: fairness without surveillance

Answers problem 2.7. Instead of filming students, the system removes the value of copying. Every student receives a different but statistically equivalent exam, assembled in real time from a calibrated question bank, with parameters and ordering varied per person. Adaptive mode goes further, adjusting question difficulty to the student's demonstrated level the way standardized tests like the GRE do, which measures ability more precisely with fewer questions. After the fact, answer-pattern analysis flags improbable similarity clusters for human review. Professors get integrity; students get privacy; nobody gets filmed in their bedroom.


### 5.3 Accreditation Autopilot

Answers problems 2.4 and 2.6. Every assignment, exam question, and grade in the platform is tagged, at creation time, to the course learning outcomes it measures. From that moment, accreditation stops being an event and becomes a byproduct: course specification files, outcome attainment statistics, and NAQAAE-aligned reports are generated on demand, in minutes, from data that is always current. The weeks of manual assembly every cycle disappear. In our conversations while researching this proposal, this is the feature that university administrators respond to most strongly, because it converts directly into staff time.


### 5.4 Academic Air-Traffic Control

Answers problem 2.8. Because the platform sees every course at once, it can do what no individual professor can: detect collisions before they happen. When three major deadlines and a midterm converge on the same cohort in the same week, the system flags it weeks in advance, shows each professor the combined load their students are facing, and suggests reschedules that respect each course's constraints. Students see their upcoming workload the way a pilot sees weather. Nothing on the market does cross-course load balancing; Canvas shows a calendar and leaves the collision to the students.


### 5.5 Smart Timetabling and a Registration Assistant

An extension of the same idea to the institutional level. Exam schedules and room assignments are currently solved by hand in spreadsheets, a genuinely hard optimization problem that consumes the registrar's office every term. The platform formulates it as a constraint-solving problem: no student with two exams at once, room capacities respected, gaps distributed fairly, invigilation balanced. The registrar reviews and adjusts a proposed schedule instead of building one from nothing.

The same engine faces the student at registration time. Instead of assembling a timetable by trial and error, a student states preferences, such as preferred instructors, free days, or morning versus evening sessions, and receives ranked, conflict-free schedule options that already respect prerequisites and seat availability, submitted for approval in one step. Registration week stops being a puzzle-solving competition. Both capabilities depend on something no other feature in this proposal needs: deep integration with the university’s student information system, where enrollment records, prerequisites, seat capacities, and room inventories actually live. That integration is scoped explicitly in Phase 0, and it is the reason these features are scheduled last in Section 11.


### 5.6 AI Academic Advisor: instant answers, long-term plans, early warnings

Answers problems 2.9 and 2.10. The platform includes a bilingual advising assistant, in Arabic and English, grounded strictly in the university's own bylaws, curricula, and course data. It answers policy and planning questions instantly, cites the exact source it drew from, and refuses to guess when no source exists. Because the assistant lives inside the platform that owns the data, its knowledge updates the moment a regulation, prerequisite, or course offering changes. This is the decisive advantage over standalone advising chatbots, which depend on manually curated document collections that go stale and cover one program at a time.

On top of it sits a degree planner: prerequisite-aware, multi-semester study plans that recalculate live, with what-if scenarios a student can actually play with, such as postponing a course and watching the graduation date move, or switching a track and seeing the new path. And underneath, the same data finally answers problem 2.9: when a student's submission timing, attendance, and quiz trajectory start sliding together, their advisor is notified weeks before the failing grade becomes a fact, with the evidence attached. Advisors stop being a queue and become an early-response team.


### 5.7 Skill Graph: a record of what students can do

A transcript says a student got a B+ in a database course. It does not say she can design a normalized schema, tune a slow query, or migrate a production system. The Skill Graph does. Every piece of real work a student completes in the platform feeds a verified map of demonstrated competencies, which becomes an evidence-backed profile employers can actually read, and which the university can point to when it talks about graduate quality. Grades are not replaced; they are finally explained.


### 5.8 Career GPS: the answer to “why am I taking this course?”

Answers problem 2.11, and we consider it the heart of the platform. It has five connected parts.

**Market X-ray.** Open any course and, alongside the syllabus, see the live labor market for what it teaches: how many open positions in Egypt and remotely currently require these skills, drawn from job platforms such as Wuzzuf and LinkedIn through their official interfaces and data partnerships rather than scraping; typical junior salaries; what freelancers earn per project using them. Down to the level of a single lecture: the session on database indexing carries a tag showing that “speed up a slow database” is a service clients actually pay for.

**Personal GPS.** Each student sees a live map: here is your skill profile today, here is the nearest role you are trending toward, here is your current match percentage, and here is exactly what closes the gap. A what-if simulator lets a student see how choosing an elective or finishing a project moves their position. A student can also paste any real job posting and receive a fit report in seconds: match percentage, missing skills, and exactly which courses and electives close each gap. The abstract question “why this course?” becomes a visible line from this week's lecture to a job title and a starting salary.

**Real-work engine.** This is the part we care about most. The platform matches students with small, real, paid tasks appropriate to their current level, sourced from freelance platforms, from companies the university partners with, and from local businesses, and presents them as optional quests attached to the relevant courses. A second-year student who just learned web fundamentals completes a real fifty-dollar task and gets paid. The first time a student earns money from something taught in a lecture, their relationship with studying changes permanently: the course stops being an obligation and becomes an investment. Some coursework itself can draw from a bank of real problems contributed by partner companies instead of invented exercises. We are also aware that paying students for real work raises contractual, tax, and liability questions that a university must get right; the legal structure for this feature will be scoped with the university’s legal office during the feasibility study, before any of it is built.

**Interview Studio.** When the GPS shows a target role, the platform closes the last mile. Mock interviews are generated from the actual job description rather than a generic question bank, taken in text or by voice, with structured feedback on technical answers and communication, and a readiness score tracked across attempts. Students can import an existing CV to seed their profile, but the verified portfolio remains the primary record, because employers trust evidence over self-description.

**Automatic portfolio.** Every completed piece of real work is documented into a verified portfolio, cryptographically signed by the university so any employer anywhere can confirm it is genuine in seconds. Students graduate holding proof of work and earnings history, not only a grade sheet.


## 6. How This Compares With What Already Exists

We did not design this in a vacuum, and we think it strengthens the proposal to show what we measured it against. Commercial platforms such as Canvas, Moodle, and Blackboard cover course management and stop there: nothing in Section 5 exists in any of them. Separately, AI advising assistants are beginning to appear as university projects. The strongest recent example we studied is NUPal, a 2026 senior project at Nile University: a genuinely well-engineered student companion that answers policy questions with retrieval-based AI, recommends courses and schedules, and offers career tools including job-fit reports and mock interviews. Its existence is useful evidence of real demand for two capabilities we have incorporated into this proposal, the AI Academic Advisor in Section 5.6 and the Interview Studio in Section 5.8.

It also demonstrates, through its own published limitations, the structural problem the EUI App is designed to avoid. A companion that sits beside the university's systems has to hand-curate its knowledge base document by document, goes stale the moment a regulation changes, and covers one program at one university, because it does not own the data it reasons over. The EUI App is the system of record itself: advising, career profiles, attendance, accreditation evidence, and analytics all read from the same live source, and stay current by construction. That is the difference between a helpful add-on and infrastructure. The remaining capabilities in this proposal, meaning verified hardware-free attendance, exam integrity without surveillance, accreditation automation, cross-course load balancing, and paid real-world student work, have, to the best of our research, no equivalent in any deployed university platform, commercial or academic.


## 7. How It Will Be Built: The Engineering Process

We intend to run this as a proper software engineering project, not a student experiment, following the full development lifecycle with a named deliverable at every stage.

**Requirements and analysis.** Structured interviews with the stakeholders this system must serve: students, professors and TAs, the registrar, the quality assurance unit, and the IT department. Current workflows (attendance, grading, advising, accreditation reporting, exam scheduling) documented as they exist today. Deliverable: a requirements specification signed off by a faculty sponsor, and a feasibility and cost study with real numbers.

**Design.** System architecture, data model, API contracts, and interface prototypes, with the prototypes reviewed by actual students and professors before a line of production code is written. Security is designed here, not patched later: threat modeling for each feature, especially attendance and exams. Deliverable: a reviewed design document and clickable prototypes.

**Implementation.** Iterative development in short sprints, mandatory code review among the three of us and with our sponsor, automated tests written alongside features rather than after them, and continuous integration so the system is always in a working state. The parity layer is built first, because trust is earned on fundamentals. Deliverable at each sprint: working, tested software.

**Testing.** Four levels: automated unit and integration tests targeting high coverage of critical paths; performance testing against defined targets; security testing against the OWASP standard plus an independent penetration test before any production use; and user acceptance testing with the pilot course participants. Deliverable: test reports and the external security assessment.

**Pilot deployment.** One or two volunteer courses run on the platform for a full semester, alongside Canvas, so nobody's grades depend on a new system. Running two systems in parallel usually means the professor enters everything twice, and that is exactly how pilots lose their volunteers, so that burden falls on us instead: we will build an import tool that pulls course content across from Canvas, and wherever synchronization is impractical we will do the duplicate entry ourselves. Real usage, real feedback, measured results. Deliverable: a pilot evaluation report with the metrics in Section 12.

**Governance.** The work is supervised by the faculty sponsor and reviewed monthly by a small steering committee: the sponsor plus a representative each from the IT department and the quality assurance unit. Anything that touches grades, attendance, or personal data passes through that committee before it reaches a pilot user. Deliverable: monthly review minutes on record.

**Maintenance and handover.** Documentation written from day one, an operations runbook, and a continuity plan so the platform is never dependent on any individual: the natural model is a small supervised student team that renews each year, which also turns the platform into a permanent training ground for EUI students.


## 8. Technology, Briefly

The platform will use a modern, well-proven stack (a TypeScript web application, a PostgreSQL database, and standard object storage for files) hosted on infrastructure the university controls, keeping data inside jurisdictions the university chooses. The AI-assisted features (the advising assistant, question generation, grading assistance, market analysis, early-warning signals) are all designed human-in-the-loop: the system drafts, flags, and suggests; a human approves anything that touches a grade or a student's record, and the advising assistant cites its sources and abstains rather than invent an answer. Full architecture documents are available on request; we have kept this section short deliberately, because technology choices should follow the requirements study, not precede it.


## 9. Security and Data Protection

We want to be direct about something, because it matters more in a security section than anywhere else: no system on earth is one hundred percent secure, and a proposal that promised that would be a proposal you should not trust. What we can promise is the discipline that serious systems are built with.

Concretely: security designed in from the requirements stage, not added later; the OWASP application security standard used as a working checklist; role-based access control so every user sees exactly what their role permits and nothing more; encryption of data in transit and at rest; multi-factor authentication for staff and administrator accounts; complete audit logs of every sensitive action; rate limiting at the gateway; and automated scanning of every software dependency. Before the platform touches real production data, it undergoes an independent penetration test, and the findings are shared with the IT department, not hidden.

On privacy specifically: the platform will be built to comply with Egypt's Personal Data Protection Law (Law 151 of 2020). The attendance protocol is deliberately privacy-first, with no cameras, no audio recording, no location tracking, and biometric checks that never leave the student's own device. The same principle governs the career features: a student's profile and portfolio are theirs, shared with employers only when the student chooses. Students should never have to trade their privacy for a working university system.


## 10. What It Costs, and What It Saves

We do not have access to the university's Canvas contract, so we will not invent a savings percentage; that number belongs in the feasibility study in Phase 0, computed side by side with real invoices. What we can describe honestly is the structure of the difference. Commercial LMS licensing is priced per active user, per year, in foreign currency, forever, and at the end of it the university owns nothing. A university-built platform replaces that recurring license with infrastructure costs (hosting, storage, and metered AI usage) that the university controls, can optimize, and pays for in whatever way suits it. Development cost in this proposal is unusually low because the developers are recent graduates of the university building it in partnership with EUI, not a commercial vendor billing for a delivery team.

The deeper point is that the same money changes category: from rent to asset. An owned platform can be extended without vendor negotiations, adapted to every EUI-specific need in Section 5, and, if it succeeds, offered to other Egyptian universities, at which point the cost center becomes a revenue line and EUI becomes the university that built it first.

Ownership should not rest on goodwill, so we will put it in writing: at the start of Phase 0 we will sign an intellectual property assignment agreement transferring all rights in the platform’s code, designs, and documentation to EUI. The university’s ownership is settled before the first line of code is written, not negotiated after it.

The same honesty applies to our own engagement and to the pilot’s running costs. Phase 0 we will do as volunteers. From Phase 1 onward, the form of our engagement, whether stipend, contract, or employment, should be defined in the Phase 0 feasibility study, with real numbers on the table next to the real invoices, so the university is never asked to approve an open-ended commitment. The pilot itself is cheap to run: hosting and metered AI usage for one or two courses, on the order of a few thousand Egyptian pounds per month, with the exact figure in the feasibility study.


## 11. Timeline

**Phase 0 (about six weeks):** stakeholder interviews, requirements specification, feasibility and cost study, security plan, the intellectual property assignment agreement, and an integration plan for the university’s student information system agreed with the IT department. No code, deliberately.

**Phase 1 (one semester):** the parity core, scoped deliberately to what the pilot courses actually use (university-email login, courses, materials, assignments, grading, quizzes, announcements, calendar) rather than to everything Canvas offers, together with the Canvas content import tool from Section 7, plus the Proof-of-Presence attendance pilot, running in one or two volunteer courses alongside Canvas.

**Phase 2 (second semester):** the Accreditation Autopilot built with the quality assurance unit, the Exam Integrity Engine, Academic Air-Traffic Control, and the AI Academic Advisor; the pilot widens to a full department.

**Phase 3 (third semester):** Career GPS with the Interview Studio, the Skill Graph, and Smart Timetabling with the Registration Assistant; final evaluation report and an evidence-based decision on wider rollout.

Taken together: roughly two academic years from approval to the final evaluation report, with a decision point at the end of every phase, so the university is never committed beyond the phase in front of it.


## 12. How We Will Judge Success

The pilot should be judged on numbers agreed before it starts, not on enthusiasm after it ends. We propose these:

- attendance captured in under thirty seconds of lecture time, with accuracy measured against manual counts;
- measurable reduction in professor hours spent on grading and on accreditation paperwork, reported by the professors themselves;
- accreditation course files generated in minutes rather than weeks, verified by the quality assurance unit;
- a measured share of routine advising questions answered instantly and correctly by the assistant, every answer citing its source, verified by faculty reviewers;
- median page loads under one second on campus networks, and core study features usable offline;
- student and faculty satisfaction surveys at mid-semester and end of semester, with results reported whatever they say;
- an independent security assessment with no unresolved critical findings before any production use.

## 13. Risks, Stated Plainly

A proposal that lists no risks has not been thought through. These are the real ones, and what we intend to do about each.

**A team of three.** The plan is deliberately phased so the core stays small, documentation starts on day one, all code is cross-reviewed and supervised by a faculty sponsor, and the continuity model is a renewing supervised student team, so the platform never depends on any one person, including us.

**Adoption resistance.** Nobody is forced to switch. The pilot runs with volunteer professors, in parallel with Canvas, and expansion happens only on evidence. Systems earn adoption; they should not demand it. The double-entry burden of the parallel run falls on us, not on the volunteer professors, as described in Section 7.

**AI mistakes.** Any AI feature that touches grades or records is advisory: it drafts and flags, a human decides. The advising assistant answers only from cited university sources and abstains otherwise. Accuracy is measured and reported during the pilot rather than assumed.

**Security.** The pilot uses no sensitive production data without IT approval, and nothing goes to production before the independent security assessment described in Section 9.

**External dependencies.** Smart timetabling and the registration assistant depend on integration with the student information system, and the real-work engine depends on legal arrangements for paying students. Both are scoped in Phase 0, scheduled late in the plan, and severable: if either proves impractical, the rest of the platform loses nothing.

**Scope.** Section 5 is ambitious by design, but the phasing in Section 11 means the university is never betting on the whole vision at once; each phase stands on the results of the previous one.


## 14. What We Are Asking For

No budget commitment and no decision about replacing Canvas. At this stage we are asking for four things:

- approval to proceed with the supervised pilot described above;
- a faculty sponsor to supervise the work and review the engineering;
- introductions to the IT department, the registrar's office, and the quality assurance unit for the requirements phase;
- one or two volunteer courses willing to run the pilot next semester, alongside Canvas.
Before any of it starts, we will sign the intellectual property assignment described in Section 10, so that ownership is settled before the work begins.


## 15. Closing

EUI teaches informatics. The strongest possible statement of what that education produces is not a brochure; it is infrastructure the university runs on, built by its own graduates, owned outright, and designed around problems that global vendors have no reason to care about: our accreditation, our connectivity, our language, our job market, and our students' motivation. We lived the problems in Section 2 for years as students here, and we graduated with them unsolved. We would like to come back and build the answer, in partnership with the university and under its supervision, and to be measured on the results.

**Seif El Zeiny**

**Mohamed Hares**

**Ahmed Adel**

Egypt University of Informatics
