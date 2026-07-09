/**
 * Integration: per-student exam variation + similarity analysis over real
 * attempts. Needs DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { users } from "../src/db/schema";

const dbUrl = process.env.DATABASE_URL;
const run = `x${Date.now().toString(36)}`;
const PASSWORD = "integration-test-pass-1";

describe.skipIf(!dbUrl)("exam integrity", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profToken: string;
  const studentTokens: string[] = [];
  let courseId: string;
  let quizId: string;

  // The bank: 5 mcq questions, correct answer is always original option 0
  // ("right"). Options are distinct so we can identify them by text.
  const BANK = [0, 1, 2, 3, 4].map((n) => ({
    kind: "mcq" as const,
    prompt: `Question ${n}`,
    options: [`right-${n}`, `wrong-a-${n}`, `wrong-b-${n}`, `wrong-c-${n}`],
    correctIndex: 0,
    points: 1,
  }));

  async function takeQuiz(token: string, answerBy: (prompt: string, options: string[]) => number) {
    const attempt = await app.inject({
      method: "POST",
      url: `/api/quizzes/${quizId}/attempts`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect([200, 201]).toContain(attempt.statusCode);
    const { questions } = attempt.json() as {
      questions: { id: string; prompt: string; options: string[] }[];
    };
    const answers: Record<string, number> = {};
    for (const question of questions) {
      answers[question.id] = answerBy(question.prompt, question.options);
    }
    const submit = await app.inject({
      method: "POST",
      url: `/api/attempts/${attempt.json().attempt.id}/submit`,
      headers: { authorization: `Bearer ${token}` },
      payload: { answers },
    });
    expect(submit.statusCode).toBe(200);
    return { questions, result: submit.json() as { score: number; maxScore: number } };
  }

  beforeAll(async () => {
    app = await buildApp(loadConfig({ ...process.env, NODE_ENV: "test" }));

    const prof = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `prof.${run}@eui.edu.eg`, fullName: "Integrity Prof", password: PASSWORD },
    });
    profToken = prof.json().token;
    await app.db.update(users).set({ role: "professor" }).where(eq(users.id, prof.json().user.id));

    const code = `INT${String(Date.now() % 1000).padStart(3, "0")}`;
    const course = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${profToken}` },
      payload: { code, titleEn: "Integrity", titleAr: "النزاهة", term: `T-${run}` },
    });
    courseId = course.json().course.id;

    for (const name of ["copya", "copyb", "honest"]) {
      const res = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: { email: `${name}.${run}@eui.edu.eg`, fullName: `S ${name}`, password: PASSWORD },
      });
      studentTokens.push(res.json().token);
      await app.inject({
        method: "POST",
        url: "/api/courses/join",
        headers: { authorization: `Bearer ${res.json().token}` },
        payload: { code },
      });
    }

    const quiz = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/quizzes`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        title: "Varied exam",
        closesAt: new Date(Date.now() + 3600_000).toISOString(),
        questions: BANK,
      },
    });
    expect(quiz.statusCode).toBe(201);
    quizId = quiz.json().quiz.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it("marks correctly through shuffled options (pick the right one by text)", async () => {
    const { questions, result } = await takeQuiz(studentTokens[2]!, (prompt, options) =>
      options.findIndex((option) => option.startsWith("right-")),
    );
    expect(questions).toHaveLength(5);
    // Served options are a permutation of the originals.
    for (const question of questions) {
      expect([...question.options].sort()).toEqual(
        [...BANK.find((b) => b.prompt === question.prompt)!.options].sort(),
      );
    }
    expect(result.score).toBe(5);
    expect(result.maxScore).toBe(5);
  });

  it("copycats picking identical wrong options get flagged; honest student does not", async () => {
    // Both copycats always pick "wrong-a-N" — identical wrong answers on
    // every question regardless of each attempt's option order.
    for (const token of [studentTokens[0]!, studentTokens[1]!]) {
      const { result } = await takeQuiz(token, (prompt, options) =>
        options.findIndex((option) => option.startsWith("wrong-a-")),
      );
      expect(result.score).toBe(0);
    }

    const res = await app.inject({
      method: "GET",
      url: `/api/quizzes/${quizId}/integrity`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      analyzedAttempts: number;
      flagged: { studentA: string; studentB: string; identicalWrongAnswers: number }[];
    };
    expect(body.analyzedAttempts).toBe(3);
    expect(body.flagged).toHaveLength(1);
    const pair = body.flagged[0]!;
    expect([pair.studentA, pair.studentB].sort()).toEqual(["S copya", "S copyb"]);
    expect(pair.identicalWrongAnswers).toBe(5);
  });

  it("students cannot run integrity analysis", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/quizzes/${quizId}/integrity`,
      headers: { authorization: `Bearer ${studentTokens[0]}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it("bank subsets serve the configured number of questions", async () => {
    const subsetQuiz = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/quizzes`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        title: "Subset exam",
        closesAt: new Date(Date.now() + 3600_000).toISOString(),
        questionsPerAttempt: 2,
        questions: BANK,
      },
    });
    const attempt = await app.inject({
      method: "POST",
      url: `/api/quizzes/${subsetQuiz.json().quiz.id}/attempts`,
      headers: { authorization: `Bearer ${studentTokens[2]}` },
    });
    expect(attempt.json().questions).toHaveLength(2);
  });
});
