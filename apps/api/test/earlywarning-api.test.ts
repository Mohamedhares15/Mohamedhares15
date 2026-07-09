/**
 * Integration: early-warning endpoint over real course data.
 * Needs DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { assignments, users } from "../src/db/schema";

const dbUrl = process.env.DATABASE_URL;
const run = `e${Date.now().toString(36)}`;
const PASSWORD = "integration-test-pass-1";

describe.skipIf(!dbUrl)("early warning", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profToken: string;
  let goodToken: string;
  let riskyToken: string;
  let riskyId: string;
  let courseId: string;

  beforeAll(async () => {
    app = await buildApp(loadConfig({ ...process.env, NODE_ENV: "test" }));

    const prof = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `prof.${run}@eui.edu.eg`, fullName: "EW Prof", password: PASSWORD },
    });
    profToken = prof.json().token;
    await app.db.update(users).set({ role: "professor" }).where(eq(users.id, prof.json().user.id));

    const good = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `good.${run}@eui.edu.eg`, fullName: "Good Student", password: PASSWORD },
    });
    goodToken = good.json().token;
    const risky = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `risky.${run}@eui.edu.eg`, fullName: "Risky Student", password: PASSWORD },
    });
    riskyToken = risky.json().token;
    riskyId = risky.json().user.id;

    const code = `EWC${String(Date.now() % 1000).padStart(3, "0")}`;
    const course = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${profToken}` },
      payload: { code, titleEn: "EW Course", titleAr: "مقرر الإنذار", term: `T-${run}` },
    });
    courseId = course.json().course.id;
    for (const token of [goodToken, riskyToken]) {
      await app.inject({
        method: "POST",
        url: "/api/courses/join",
        headers: { authorization: `Bearer ${token}` },
        payload: { code },
      });
    }

    // Two assignments due soon; the good student submits both, the risky
    // student submits neither. Then we backdate the due dates so they are
    // past due without tripping "late submission" logic for the good one.
    const assignmentIds: string[] = [];
    for (const title of ["A1", "A2"]) {
      const created = await app.inject({
        method: "POST",
        url: `/api/courses/${courseId}/assignments`,
        headers: { authorization: `Bearer ${profToken}` },
        payload: { title, dueAt: new Date(Date.now() + 3600_000).toISOString(), points: 100 },
      });
      assignmentIds.push(created.json().assignment.id);
      const submitted = await app.inject({
        method: "POST",
        url: `/api/assignments/${created.json().assignment.id}/submissions`,
        headers: { authorization: `Bearer ${goodToken}` },
        payload: { content: "done on time" },
      });
      await app.inject({
        method: "POST",
        url: `/api/submissions/${submitted.json().submission.id}/grade`,
        headers: { authorization: `Bearer ${profToken}` },
        payload: { grade: 90 },
      });
    }
    for (const id of assignmentIds) {
      await app.db
        .update(assignments)
        .set({ dueAt: new Date(Date.now() - 3 * 86400_000) })
        .where(eq(assignments.id, id));
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it("flags the drifting student with evidence; the healthy one is not listed", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/early-warning`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(res.statusCode).toBe(200);
    const warnings = res.json().warnings as {
      studentId: string;
      studentName: string;
      level: string;
      signals: { kind: string; values: number[] }[];
    }[];
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.studentId).toBe(riskyId);
    const kinds = warnings[0]!.signals.map((s) => s.kind);
    expect(kinds).toContain("missed_assignments"); // 2/2 missed
    expect(kinds).toContain("low_total"); // 0% on everything
    expect(
      warnings[0]!.signals.find((s) => s.kind === "missed_assignments")!.values,
    ).toEqual([2, 2]);
  });

  it("is staff-only", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/early-warning`,
      headers: { authorization: `Bearer ${riskyToken}` },
    });
    expect(res.statusCode).toBe(403);
  });
});
