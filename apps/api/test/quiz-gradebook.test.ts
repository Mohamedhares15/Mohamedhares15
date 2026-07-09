/**
 * Integration: quizzes (create → take → auto-mark) and the gradebook that
 * aggregates them with assignments. Needs DATABASE_URL, like api.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { users } from "../src/db/schema";

const dbUrl = process.env.DATABASE_URL;
const run = `q${Date.now().toString(36)}`;
const PASSWORD = "integration-test-pass-1";

describe.skipIf(!dbUrl)("quizzes and gradebook", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profToken: string;
  let studentToken: string;
  let courseId: string;
  let quizId: string;
  let questions: { id: string; kind: string; options: string[] | null }[];
  let attemptId: string;
  let assignmentId: string;

  beforeAll(async () => {
    app = await buildApp(loadConfig({ ...process.env, NODE_ENV: "test" }));

    const prof = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `prof.${run}@eui.edu.eg`, fullName: "Quiz Prof", password: PASSWORD },
    });
    profToken = prof.json().token;
    await app.db
      .update(users)
      .set({ role: "professor" })
      .where(eq(users.id, prof.json().user.id));

    const student = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `stud.${run}@eui.edu.eg`, fullName: "Quiz Student", password: PASSWORD },
    });
    studentToken = student.json().token;

    const code = `QZE${String(Date.now() % 1000).padStart(3, "0")}`;
    const course = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${profToken}` },
      payload: { code, titleEn: "Quiz Course", titleAr: "مقرر الاختبارات", term: `T-${run}` },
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

  it("staff creates a quiz with a mixed question bank", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/quizzes`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        title: "Quiz 1 — SQL",
        closesAt: new Date(Date.now() + 3600_000).toISOString(),
        timeLimitMinutes: 30,
        questions: [
          {
            kind: "mcq",
            prompt: "Which clause filters rows?",
            options: ["ORDER BY", "WHERE", "GROUP BY"],
            correctIndex: 1,
            points: 2,
          },
          {
            kind: "multi",
            prompt: "Which are aggregate functions?",
            options: ["SUM", "WHERE", "COUNT", "JOIN"],
            correctIndices: [0, 2],
            points: 2,
          },
          { kind: "true_false", prompt: "A primary key can be NULL.", correctAnswer: false },
          {
            kind: "short_answer",
            prompt: "Index structure used by most RDBMS?",
            acceptedAnswers: ["b-tree", "btree", "b tree"],
          },
        ],
      },
    });
    expect(res.statusCode).toBe(201);
    quizId = res.json().quiz.id;
  });

  it("rejects a quiz whose correctIndex is out of range", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/quizzes`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        title: "Broken",
        closesAt: new Date(Date.now() + 3600_000).toISOString(),
        questions: [
          { kind: "mcq", prompt: "?", options: ["a", "b"], correctIndex: 5 },
        ],
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it("starting an attempt returns questions without the answer key", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/quizzes/${quizId}/attempts`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    attemptId = body.attempt.id;
    questions = body.questions;
    expect(questions).toHaveLength(4);
    expect(body.deadline).toBeDefined();
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("correctIndex");
    expect(raw).not.toContain("correctAnswer");
    expect(raw).not.toContain("acceptedAnswers");
    expect(raw).not.toContain("correctIndices");
  });

  it("staff cannot take their own quiz", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/quizzes/${quizId}/attempts`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it("auto-marks a submission: 3 of 4 correct (answering by option text, since order is per-attempt)", async () => {
    const byKind = (kind: string) => questions.find((q) => q.kind === kind)!;
    const mcq = byKind("mcq");
    const multi = byKind("multi");
    const tf = byKind("true_false");
    const sa = byKind("short_answer");
    const res = await app.inject({
      method: "POST",
      url: `/api/attempts/${attemptId}/submit`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {
        answers: {
          [mcq.id]: mcq.options!.indexOf("WHERE"), // correct (+2)
          [multi.id]: [multi.options!.indexOf("SUM"), multi.options!.indexOf("COUNT")], // correct (+2)
          [tf.id]: true, // wrong
          [sa.id]: "B-Tree", // correct (+1)
        },
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().score).toBe(5);
    expect(res.json().maxScore).toBe(6);
  });

  it("refuses a second submission", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/attempts/${attemptId}/submit`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { answers: {} },
    });
    expect(res.statusCode).toBe(409);

    const restart = await app.inject({
      method: "POST",
      url: `/api/quizzes/${quizId}/attempts`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(restart.statusCode).toBe(409);
  });

  it("instructor sees the attempt roster with scores", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/quizzes/${quizId}/attempts`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().attempts).toHaveLength(1);
    expect(res.json().attempts[0].score).toBe("5.00");
  });

  it("gradebook combines assignments and quizzes with weights", async () => {
    const created = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/assignments`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        title: "A1",
        dueAt: new Date(Date.now() + 86400_000).toISOString(),
        points: 100,
      },
    });
    assignmentId = created.json().assignment.id;

    const submitted = await app.inject({
      method: "POST",
      url: `/api/assignments/${assignmentId}/submissions`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { content: "answer" },
    });
    await app.inject({
      method: "POST",
      url: `/api/submissions/${submitted.json().submission.id}/grade`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { grade: 80 },
    });

    await app.inject({
      method: "PATCH",
      url: `/api/courses/${courseId}/weights`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { assignmentWeightPct: 60 },
    });

    const staffBook = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/gradebook`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(staffBook.statusCode).toBe(200);
    const row = staffBook.json().rows[0];
    expect(row.assignmentPct).toBe(80);
    expect(row.quizPct).toBeCloseTo(83.33, 1); // 5/6
    expect(row.totalPct).toBeCloseTo(80 * 0.6 + 83.33 * 0.4, 1);

    // Student sees only their own row.
    const studentBook = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/gradebook`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(studentBook.json().rows).toHaveLength(1);

    // CSV export is staff-only.
    const csvDenied = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/gradebook.csv`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(csvDenied.statusCode).toBe(403);
    const csv = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/gradebook.csv`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.body).toContain("Quiz Student");
  });

  it("quiz close time appears in the calendar as a deadline", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/calendar",
      headers: { authorization: `Bearer ${studentToken}` },
    });
    const items = res.json().items as { id: string; kind: string }[];
    expect(items.some((i) => i.id === quizId && i.kind === "deadline")).toBe(true);
  });
});
