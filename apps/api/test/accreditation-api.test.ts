/**
 * Integration: outcomes upsert + the on-demand accreditation report over
 * real graded work. Needs DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { users } from "../src/db/schema";

const dbUrl = process.env.DATABASE_URL;
const run = `r${Date.now().toString(36)}`;
const PASSWORD = "integration-test-pass-1";

describe.skipIf(!dbUrl)("accreditation report", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profToken: string;
  let studentToken: string;
  let courseId: string;

  beforeAll(async () => {
    app = await buildApp(loadConfig({ ...process.env, NODE_ENV: "test" }));

    const prof = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `prof.${run}@eui.edu.eg`, fullName: "Accr Prof", password: PASSWORD },
    });
    profToken = prof.json().token;
    await app.db.update(users).set({ role: "professor" }).where(eq(users.id, prof.json().user.id));

    const student = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `stud.${run}@eui.edu.eg`, fullName: "Accr Student", password: PASSWORD },
    });
    studentToken = student.json().token;

    const code = `ACC${String(Date.now() % 1000).padStart(3, "0")}`;
    const course = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${profToken}` },
      payload: { code, titleEn: "Accr Course", titleAr: "مقرر الاعتماد", term: `T-${run}` },
    });
    courseId = course.json().course.id;
    await app.inject({
      method: "POST",
      url: "/api/courses/join",
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { code },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("staff define outcomes with descriptions; upsert is idempotent", async () => {
    const first = await app.inject({
      method: "PUT",
      url: `/api/courses/${courseId}/outcomes`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        outcomes: [
          { code: "lo1", description: "Design a normalized schema" },
          { code: "LO2", description: "Write efficient SQL" },
        ],
      },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().outcomes).toHaveLength(2);
    expect(first.json().outcomes[0].code).toBe("LO1"); // uppercased

    const updated = await app.inject({
      method: "PUT",
      url: `/api/courses/${courseId}/outcomes`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { outcomes: [{ code: "LO1", description: "Design and normalize schemas" }] },
    });
    expect(updated.json().outcomes).toHaveLength(2); // no duplicate
    expect(
      updated.json().outcomes.find((o: { code: string }) => o.code === "LO1").description,
    ).toBe("Design and normalize schemas");

    const denied = await app.inject({
      method: "PUT",
      url: `/api/courses/${courseId}/outcomes`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { outcomes: [{ code: "LO9", description: "" }] },
    });
    expect(denied.statusCode).toBe(403);
  });

  it("computes attainment from graded assignments and tagged quizzes", async () => {
    // Assignment tagged LO1, graded 90/100.
    const assignment = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/assignments`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        title: "A1",
        dueAt: new Date(Date.now() + 86400_000).toISOString(),
        points: 100,
        outcomeCodes: ["LO1"],
      },
    });
    const submitted = await app.inject({
      method: "POST",
      url: `/api/assignments/${assignment.json().assignment.id}/submissions`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { content: "answer" },
    });
    await app.inject({
      method: "POST",
      url: `/api/submissions/${submitted.json().submission.id}/grade`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { grade: 90 },
    });

    // Quiz tagged LO1+LO2, student scores 1/2.
    const quiz = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/quizzes`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        title: "Q1",
        closesAt: new Date(Date.now() + 3600_000).toISOString(),
        outcomeCodes: ["LO1", "LO2"],
        questions: [
          { kind: "true_false", prompt: "P1?", correctAnswer: true },
          { kind: "true_false", prompt: "P2?", correctAnswer: true },
        ],
      },
    });
    const attempt = await app.inject({
      method: "POST",
      url: `/api/quizzes/${quiz.json().quiz.id}/attempts`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    const [tf1, tf2] = attempt.json().questions;
    await app.inject({
      method: "POST",
      url: `/api/attempts/${attempt.json().attempt.id}/submit`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { answers: { [tf1.id]: true, [tf2.id]: false } },
    });

    const denied = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/accreditation/report`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(denied.statusCode).toBe(403);

    const res = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/accreditation/report`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(res.statusCode).toBe(200);
    const report = res.json().report;

    expect(report.enrolledStudents).toBe(1);
    expect(report.totalAssessments).toBe(2);

    const lo1 = report.outcomes.find((o: { code: string }) => o.code === "LO1");
    // LO1: avg(90/100, 1/2) = avg(0.9, 0.5) = 70%
    expect(lo1.attainmentPct).toBe(70);
    expect(lo1.assessments).toHaveLength(2);
    expect(lo1.studentsAssessed).toBe(1);
    expect(lo1.studentsAttained).toBe(1);

    const lo2 = report.outcomes.find((o: { code: string }) => o.code === "LO2");
    // LO2: quiz only → 50%, below the 60% threshold
    expect(lo2.attainmentPct).toBe(50);
    expect(lo2.studentsAttained).toBe(0);

    // Weighted total: 50/50 → (90 + 50)/2 = 70 → C bucket
    expect(report.gradeDistribution).toEqual({ A: 0, B: 0, C: 1, D: 0, F: 0 });
  });
});
