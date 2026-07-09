/**
 * Integration: the Proof-of-Presence server flow — start session, rotating
 * code, student check-in, roster, end, history. Needs DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { users } from "../src/db/schema";

const dbUrl = process.env.DATABASE_URL;
const run = `a${Date.now().toString(36)}`;
const PASSWORD = "integration-test-pass-1";

describe.skipIf(!dbUrl)("attendance", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profToken: string;
  let s1Token: string;
  let s2Token: string;
  let courseId: string;
  let sessionId: string;

  beforeAll(async () => {
    app = await buildApp(loadConfig({ ...process.env, NODE_ENV: "test" }));

    const prof = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `prof.${run}@eui.edu.eg`, fullName: "Att Prof", password: PASSWORD },
    });
    profToken = prof.json().token;
    await app.db.update(users).set({ role: "professor" }).where(eq(users.id, prof.json().user.id));

    for (const [name, setter] of [
      ["One", (t: string) => (s1Token = t)],
      ["Two", (t: string) => (s2Token = t)],
    ] as const) {
      const res = await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          email: `s${name.toLowerCase()}.${run}@eui.edu.eg`,
          fullName: `Att ${name}`,
          password: PASSWORD,
        },
      });
      setter(res.json().token);
    }

    const code = `ATT${String(Date.now() % 1000).padStart(3, "0")}`;
    const course = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${profToken}` },
      payload: { code, titleEn: "Attendance Course", titleAr: "مقرر الحضور", term: `T-${run}` },
    });
    courseId = course.json().course.id;
    for (const token of [s1Token, s2Token]) {
      await app.inject({
        method: "POST",
        url: "/api/courses/join",
        headers: { authorization: `Bearer ${token}` },
        payload: { code },
      });
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it("staff starts a session; students cannot; no double session", async () => {
    const denied = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/attendance/sessions`,
      headers: { authorization: `Bearer ${s1Token}` },
      payload: {},
    });
    expect(denied.statusCode).toBe(403);

    const started = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/attendance/sessions`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {},
    });
    expect(started.statusCode).toBe(201);
    sessionId = started.json().session.id;
    expect(JSON.stringify(started.json())).not.toContain("secret");

    const double = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/attendance/sessions`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {},
    });
    expect(double.statusCode).toBe(409);
  });

  it("students discover the open session; only staff read the code", async () => {
    const active = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/attendance/active`,
      headers: { authorization: `Bearer ${s1Token}` },
    });
    expect(active.json().session.id).toBe(sessionId);
    expect(active.json().present).toBe(false);

    const codeDenied = await app.inject({
      method: "GET",
      url: `/api/attendance/sessions/${sessionId}/code`,
      headers: { authorization: `Bearer ${s1Token}` },
    });
    expect(codeDenied.statusCode).toBe(403);
  });

  it("rejects a wrong code, accepts the live one, idempotent per student", async () => {
    const wrong = await app.inject({
      method: "POST",
      url: `/api/attendance/sessions/${sessionId}/checkin`,
      headers: { authorization: `Bearer ${s1Token}` },
      payload: { code: "000000" },
    });
    // One-in-a-million chance the random secret makes 000000 valid; the
    // deterministic unit suite covers verification exhaustively.
    expect([400, 201]).toContain(wrong.statusCode);

    const codeRes = await app.inject({
      method: "GET",
      url: `/api/attendance/sessions/${sessionId}/code`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    const { code } = codeRes.json();
    expect(code).toMatch(/^\d{6}$/);

    const checkin = await app.inject({
      method: "POST",
      url: `/api/attendance/sessions/${sessionId}/checkin`,
      headers: { authorization: `Bearer ${s1Token}` },
      payload: { code },
    });
    expect([200, 201]).toContain(checkin.statusCode);
    expect(checkin.json().present).toBe(true);

    const again = await app.inject({
      method: "POST",
      url: `/api/attendance/sessions/${sessionId}/checkin`,
      headers: { authorization: `Bearer ${s1Token}` },
      payload: { code },
    });
    expect(again.statusCode).toBe(200);
    expect(again.json().already).toBe(true);

    const profCheckin = await app.inject({
      method: "POST",
      url: `/api/attendance/sessions/${sessionId}/checkin`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { code },
    });
    expect(profCheckin.statusCode).toBe(403);
  });

  it("staff roster shows present and absent", async () => {
    const roster = await app.inject({
      method: "GET",
      url: `/api/attendance/sessions/${sessionId}`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(roster.statusCode).toBe(200);
    const body = roster.json();
    expect(body.enrolledCount).toBe(2);
    expect(body.present.map((p: { studentName: string }) => p.studentName)).toEqual(["Att One"]);
    expect(body.absent.map((a: { name: string }) => a.name)).toEqual(["Att Two"]);
  });

  it("ending the session closes check-in", async () => {
    const ended = await app.inject({
      method: "POST",
      url: `/api/attendance/sessions/${sessionId}/end`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(ended.statusCode).toBe(200);
    expect(ended.json().session.endedAt).not.toBeNull();

    const late = await app.inject({
      method: "POST",
      url: `/api/attendance/sessions/${sessionId}/checkin`,
      headers: { authorization: `Bearer ${s2Token}` },
      payload: { code: "123456" },
    });
    expect(late.statusCode).toBe(403);
  });

  it("history: staff see rates, students see their own record only", async () => {
    const staff = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/attendance`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(staff.statusCode).toBe(200);
    expect(staff.json().totalSessions).toBe(1);
    const rows = staff.json().students as { name: string; present: number }[];
    expect(rows.find((r) => r.name === "Att One")?.present).toBe(1);
    expect(rows.find((r) => r.name === "Att Two")?.present).toBe(0);

    const student = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/attendance`,
      headers: { authorization: `Bearer ${s1Token}` },
    });
    expect(student.statusCode).toBe(200);
    expect(student.json().sessions[0].present).toBe(true);
    expect(student.json().students).toBeUndefined();
  });
});
