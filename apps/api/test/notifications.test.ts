/**
 * Integration: notification fan-out on announcements, assignments, quizzes,
 * and grading, plus unread counting and mark-as-read. Needs DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { users } from "../src/db/schema";
import { createMailer, NullMailer, SmtpMailer } from "../src/lib/mailer";

const dbUrl = process.env.DATABASE_URL;
const run = `n${Date.now().toString(36)}`;
const PASSWORD = "integration-test-pass-1";

describe("createMailer", () => {
  it("is a no-op without SMTP_URL and SMTP-backed with it", () => {
    expect(createMailer({ SMTP_URL: undefined, EMAIL_FROM: "x@y.z" })).toBeInstanceOf(NullMailer);
    expect(
      createMailer({ SMTP_URL: "smtp://user:pass@localhost:2525", EMAIL_FROM: "x@y.z" }),
    ).toBeInstanceOf(SmtpMailer);
  });
});

describe.skipIf(!dbUrl)("notifications", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profToken: string;
  let s1Token: string;
  let s2Token: string;
  let courseId: string;
  let courseCode: string;

  async function unreadOf(token: string) {
    const res = await app.inject({
      method: "GET",
      url: "/api/notifications",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    return res.json() as {
      unread: number;
      notifications: { kind: string; title: string; body: string; readAt: string | null }[];
    };
  }

  beforeAll(async () => {
    app = await buildApp(loadConfig({ ...process.env, NODE_ENV: "test" }));

    const prof = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `prof.${run}@eui.edu.eg`, fullName: "Notif Prof", password: PASSWORD },
    });
    profToken = prof.json().token;
    await app.db.update(users).set({ role: "professor" }).where(eq(users.id, prof.json().user.id));

    const s1 = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `s1.${run}@eui.edu.eg`, fullName: "Student One", password: PASSWORD },
    });
    s1Token = s1.json().token;
    const s2 = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `s2.${run}@eui.edu.eg`, fullName: "Student Two", password: PASSWORD },
    });
    s2Token = s2.json().token;

    courseCode = `NTF${String(Date.now() % 1000).padStart(3, "0")}`;
    const course = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${profToken}` },
      payload: { code: courseCode, titleEn: "Notif Course", titleAr: "مقرر الإشعارات", term: `T-${run}` },
    });
    courseId = course.json().course.id;
    for (const token of [s1Token, s2Token]) {
      await app.inject({
        method: "POST",
        url: "/api/courses/join",
        headers: { authorization: `Bearer ${token}` },
        payload: { code: courseCode },
      });
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it("requires authentication", async () => {
    const res = await app.inject({ method: "GET", url: "/api/notifications" });
    expect(res.statusCode).toBe(401);
  });

  it("fans an announcement out to every enrolled student, not the author", async () => {
    await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/announcements`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { title: "Room change", body: "We move to Hall C starting Sunday." },
    });

    const s1 = await unreadOf(s1Token);
    expect(s1.unread).toBe(1);
    expect(s1.notifications[0]!.kind).toBe("announcement");
    expect(s1.notifications[0]!.title).toBe(`${courseCode}: Room change`);

    const s2 = await unreadOf(s2Token);
    expect(s2.unread).toBe(1);

    const prof = await unreadOf(profToken);
    expect(prof.unread).toBe(0);
  });

  it("notifies on new assignments and quizzes", async () => {
    await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/assignments`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { title: "A1", dueAt: new Date(Date.now() + 86400_000).toISOString(), points: 100 },
    });
    await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/quizzes`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        title: "Q1",
        closesAt: new Date(Date.now() + 86400_000).toISOString(),
        questions: [{ kind: "true_false", prompt: "?", correctAnswer: true }],
      },
    });

    const s1 = await unreadOf(s1Token);
    expect(s1.unread).toBe(3);
    expect(s1.notifications.map((n) => n.kind).sort()).toEqual([
      "announcement",
      "assignment",
      "quiz",
    ]);
  });

  it("notifies only the graded student, with the grade in the body", async () => {
    const assignments = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/assignments`,
      headers: { authorization: `Bearer ${s1Token}` },
    });
    const assignmentId = assignments.json().assignments[0].id;

    const submitted = await app.inject({
      method: "POST",
      url: `/api/assignments/${assignmentId}/submissions`,
      headers: { authorization: `Bearer ${s1Token}` },
      payload: { content: "my answer" },
    });
    await app.inject({
      method: "POST",
      url: `/api/submissions/${submitted.json().submission.id}/grade`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { grade: 85 },
    });

    const s1 = await unreadOf(s1Token);
    expect(s1.unread).toBe(4);
    const gradeNotification = s1.notifications.find((n) => n.kind === "grade");
    expect(gradeNotification?.body).toBe("85/100");

    const s2 = await unreadOf(s2Token);
    expect(s2.unread).toBe(3);
  });

  it("marks everything read, idempotently, without touching other users", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/notifications/read",
      headers: { authorization: `Bearer ${s1Token}` },
      payload: {},
    });
    expect(res.statusCode).toBe(200);

    expect((await unreadOf(s1Token)).unread).toBe(0);
    expect((await unreadOf(s2Token)).unread).toBe(3); // untouched

    const again = await app.inject({
      method: "POST",
      url: "/api/notifications/read",
      headers: { authorization: `Bearer ${s1Token}` },
      payload: {},
    });
    expect(again.statusCode).toBe(200);
  });
});
