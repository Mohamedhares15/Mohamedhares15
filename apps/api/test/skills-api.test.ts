/**
 * Integration: /me/skills over real graded, outcome-tagged work.
 * Needs DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { users } from "../src/db/schema";

const dbUrl = process.env.DATABASE_URL;
const run = `k${Date.now().toString(36)}`;
const PASSWORD = "integration-test-pass-1";

describe.skipIf(!dbUrl)("skill graph", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profToken: string;
  let studentToken: string;

  beforeAll(async () => {
    app = await buildApp(loadConfig({ ...process.env, NODE_ENV: "test" }));

    const prof = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `prof.${run}@eui.edu.eg`, fullName: "Skill Prof", password: PASSWORD },
    });
    profToken = prof.json().token;
    await app.db.update(users).set({ role: "professor" }).where(eq(users.id, prof.json().user.id));

    const student = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `stud.${run}@eui.edu.eg`, fullName: "Skill Student", password: PASSWORD },
    });
    studentToken = student.json().token;

    const code = `SKL${String(Date.now() % 1000).padStart(3, "0")}`;
    const course = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${profToken}` },
      payload: { code, titleEn: "Skill Course", titleAr: "مقرر المهارات", term: `T-${run}` },
    });
    const courseId = course.json().course.id;
    await app.inject({
      method: "POST",
      url: "/api/courses/join",
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { code },
    });
    await app.inject({
      method: "PUT",
      url: `/api/courses/${courseId}/outcomes`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        outcomes: [
          { code: "LO1", description: "Design a normalized schema" },
          { code: "LO2", description: "Tune slow queries" },
        ],
      },
    });

    // LO1: graded high. LO2: assessed but submission still pending.
    for (const [title, outcome, grade] of [
      ["Schema HW", "LO1", 92],
      ["Tuning HW", "LO2", null],
    ] as const) {
      const created = await app.inject({
        method: "POST",
        url: `/api/courses/${courseId}/assignments`,
        headers: { authorization: `Bearer ${profToken}` },
        payload: {
          title,
          dueAt: new Date(Date.now() + 86400_000).toISOString(),
          points: 100,
          outcomeCodes: [outcome],
        },
      });
      const submitted = await app.inject({
        method: "POST",
        url: `/api/assignments/${created.json().assignment.id}/submissions`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: { content: "work" },
      });
      if (grade !== null) {
        await app.inject({
          method: "POST",
          url: `/api/submissions/${submitted.json().submission.id}/grade`,
          headers: { authorization: `Bearer ${profToken}` },
          payload: { grade },
        });
      }
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it("shows demonstrated skills with evidence, in-progress without", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/me/skills",
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(res.statusCode).toBe(200);
    const courseSkills = res.json().courses as {
      courseCode: string;
      skills: {
        outcomeCode: string;
        attainmentPct: number | null;
        demonstrated: boolean;
        evidence: { title: string; earned: number; points: number }[];
      }[];
    }[];
    const course = courseSkills.find((c) => c.courseCode.startsWith("SKL"))!;
    expect(course).toBeDefined();

    const lo1 = course.skills.find((s) => s.outcomeCode === "LO1")!;
    expect(lo1.attainmentPct).toBe(92);
    expect(lo1.demonstrated).toBe(true);
    expect(lo1.evidence).toEqual([
      { title: "Schema HW", itemType: "assignment", earned: 92, points: 100 },
    ]);

    const lo2 = course.skills.find((s) => s.outcomeCode === "LO2")!;
    expect(lo2.attainmentPct).toBeNull(); // pending grade is not evidence
    expect(lo2.demonstrated).toBe(false);
  });

  it("a professor's own skill graph is empty (student enrollments only)", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/me/skills",
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().courses).toHaveLength(0);
  });
});
