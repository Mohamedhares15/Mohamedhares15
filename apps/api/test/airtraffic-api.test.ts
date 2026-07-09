/**
 * Integration: the workload radar across two courses sharing a student.
 * Needs DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { users } from "../src/db/schema";

const dbUrl = process.env.DATABASE_URL;
const run = `w${Date.now().toString(36)}`;
const PASSWORD = "integration-test-pass-1";

describe.skipIf(!dbUrl)("air-traffic control", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profAToken: string;
  let profBToken: string;
  let sharedToken: string;
  let loneToken: string;

  async function makeProfessor(label: string) {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `${label}.${run}@eui.edu.eg`, fullName: `Prof ${label}`, password: PASSWORD },
    });
    await app.db.update(users).set({ role: "professor" }).where(eq(users.id, res.json().user.id));
    return res.json().token as string;
  }

  async function makeCourse(token: string, code: string, title: string) {
    const res = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${token}` },
      payload: { code, titleEn: title, titleAr: title, term: `T-${run}` },
    });
    return { id: res.json().course.id as string, code };
  }

  beforeAll(async () => {
    app = await buildApp(loadConfig({ ...process.env, NODE_ENV: "test" }));

    profAToken = await makeProfessor("profa");
    profBToken = await makeProfessor("profb");

    const shared = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `shared.${run}@eui.edu.eg`, fullName: "Shared Student", password: PASSWORD },
    });
    sharedToken = shared.json().token;
    const lone = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `lone.${run}@eui.edu.eg`, fullName: "Lone Student", password: PASSWORD },
    });
    loneToken = lone.json().token;

    const suffix = String(Date.now() % 1000).padStart(3, "0");
    const courseA = await makeCourse(profAToken, `AAA${suffix}`, "Course A");
    const courseB = await makeCourse(profBToken, `BBB${suffix}`, "Course B");

    // Shared student takes both; lone student takes only A.
    for (const [token, codes] of [
      [sharedToken, [courseA.code, courseB.code]],
      [loneToken, [courseA.code]],
    ] as const) {
      for (const code of codes) {
        await app.inject({
          method: "POST",
          url: "/api/courses/join",
          headers: { authorization: `Bearer ${token}` },
          payload: { code },
        });
      }
    }

    // Deadlines 6 hours apart, two weeks out.
    const base = Date.now() + 14 * 86400_000;
    await app.inject({
      method: "POST",
      url: `/api/courses/${courseA.id}/assignments`,
      headers: { authorization: `Bearer ${profAToken}` },
      payload: { title: "A big project", dueAt: new Date(base).toISOString(), points: 100 },
    });
    await app.inject({
      method: "POST",
      url: `/api/courses/${courseB.id}/quizzes`,
      headers: { authorization: `Bearer ${profBToken}` },
      payload: {
        title: "B midterm quiz",
        closesAt: new Date(base + 6 * 3600_000).toISOString(),
        questions: [{ kind: "true_false", prompt: "?", correctAnswer: true }],
      },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("professor A sees the collision including course B's deadline", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/airtraffic/collisions",
      headers: { authorization: `Bearer ${profAToken}` },
    });
    expect(res.statusCode).toBe(200);
    const collisions = res.json().collisions as {
      items: { title: string }[];
      sharedStudents: number;
      severity: string;
    }[];
    expect(collisions).toHaveLength(1);
    const titles = collisions[0]!.items.map((i) => i.title).sort();
    expect(titles).toEqual(["A big project", "B midterm quiz"]);
    expect(collisions[0]!.sharedStudents).toBe(1); // only the shared student
  });

  it("the shared student sees their clash; the lone student does not", async () => {
    const shared = await app.inject({
      method: "GET",
      url: "/api/airtraffic/collisions",
      headers: { authorization: `Bearer ${sharedToken}` },
    });
    expect(shared.json().collisions).toHaveLength(1);

    const lone = await app.inject({
      method: "GET",
      url: "/api/airtraffic/collisions",
      headers: { authorization: `Bearer ${loneToken}` },
    });
    expect(lone.json().collisions).toHaveLength(0);
  });

  it("requires authentication", async () => {
    const res = await app.inject({ method: "GET", url: "/api/airtraffic/collisions" });
    expect(res.statusCode).toBe(401);
  });
});
