/**
 * Integration tests: the full parity-core flow through real HTTP handlers and
 * a real PostgreSQL database. Skipped when DATABASE_URL is not set (CI always
 * sets it; locally run `docker compose up -d db && npm run db:push` first).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { users } from "../src/db/schema";

const dbUrl = process.env.DATABASE_URL;
const run = Date.now().toString(36);
const PASSWORD = "integration-test-pass-1";

describe.skipIf(!dbUrl)("parity-core flow", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profToken: string;
  let studentToken: string;
  let courseId: string;
  let courseCode: string;
  let assignmentId: string;
  let submissionId: string;

  beforeAll(async () => {
    app = await buildApp(loadConfig({ ...process.env, NODE_ENV: "test" }));
  });

  afterAll(async () => {
    await app?.close();
  });

  async function register(email: string, fullName: string) {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email, fullName, password: PASSWORD },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { token: string; user: { id: string } };
  }

  it("rejects registration outside the university domain", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `x${run}@gmail.com`, fullName: "Out Sider", password: PASSWORD },
    });
    expect(res.statusCode).toBe(403);
  });

  it("registers a professor and a student", async () => {
    const prof = await register(`prof.${run}@eui.edu.eg`, "Prof Test");
    // Registration always creates students; elevation is an admin action.
    await app.db.update(users).set({ role: "professor" }).where(eq(users.id, prof.user.id));
    profToken = prof.token;

    const student = await register(`student.${run}@eui.edu.eg`, "Student Test");
    studentToken = student.token;
  });

  it("requires authentication", async () => {
    const res = await app.inject({ method: "GET", url: "/api/courses" });
    expect(res.statusCode).toBe(401);
  });

  it("lets a professor create a course, but not a student", async () => {
    // Codes must be letters + 3 digits; uniqueness comes from the per-run term.
    courseCode = `TST${String(Date.now() % 1000).padStart(3, "0")}`;
    const payload = {
      code: courseCode,
      titleEn: "Integration Testing",
      titleAr: "اختبار التكامل",
      term: `T-${run}`,
    };

    const denied = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${studentToken}` },
      payload,
    });
    expect(denied.statusCode).toBe(403);

    const created = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${profToken}` },
      payload,
    });
    expect(created.statusCode).toBe(201);
    courseId = created.json().course.id;
  });

  it("lets a student join by course code and see the course", async () => {
    const joined = await app.inject({
      method: "POST",
      url: "/api/courses/join",
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { code: courseCode },
    });
    expect(joined.statusCode).toBe(201);

    const list = await app.inject({
      method: "GET",
      url: "/api/courses",
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(list.statusCode).toBe(200);
    const codes = list.json().courses.map((c: { code: string }) => c.code);
    expect(codes).toContain(courseCode);
  });

  it("blocks students from posting announcements, allows staff", async () => {
    const denied = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/announcements`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { title: "Hi", body: "Nope" },
    });
    expect(denied.statusCode).toBe(403);

    const posted = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/announcements`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { title: "Welcome", body: "First lecture Sunday." },
    });
    expect(posted.statusCode).toBe(201);

    const seen = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/announcements`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(seen.statusCode).toBe(200);
    expect(seen.json().announcements[0].title).toBe("Welcome");
    expect(seen.json().announcements[0].authorName).toBe("Prof Test");
  });

  it("creates an assignment with learning-outcome tags", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/assignments`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: {
        title: "Assignment 1",
        description: "Do the thing",
        dueAt: new Date(Date.now() + 7 * 86400000).toISOString(),
        points: 100,
        outcomeCodes: ["LO1", "LO2"],
      },
    });
    expect(res.statusCode).toBe(201);
    assignmentId = res.json().assignment.id;

    const detail = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}`,
      headers: { authorization: `Bearer ${profToken}` },
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().outcomes.map((o: { code: string }) => o.code)).toEqual(["LO1", "LO2"]);
  });

  it("accepts a submission, and resubmission clears the grade", async () => {
    const first = await app.inject({
      method: "POST",
      url: `/api/assignments/${assignmentId}/submissions`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { content: "My first answer" },
    });
    expect(first.statusCode).toBe(201);
    expect(first.json().late).toBe(false);
    submissionId = first.json().submission.id;

    const graded = await app.inject({
      method: "POST",
      url: `/api/submissions/${submissionId}/grade`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { grade: 90, feedback: "Good" },
    });
    expect(graded.statusCode).toBe(200);

    const resubmit = await app.inject({
      method: "POST",
      url: `/api/assignments/${assignmentId}/submissions`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { content: "My better answer" },
    });
    expect(resubmit.statusCode).toBe(201);
    expect(resubmit.json().submission.grade).toBeNull();
  });

  it("enforces grade bounds and instructor-only grading", async () => {
    const tooHigh = await app.inject({
      method: "POST",
      url: `/api/submissions/${submissionId}/grade`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { grade: 150 },
    });
    expect(tooHigh.statusCode).toBe(400);

    const byStudent = await app.inject({
      method: "POST",
      url: `/api/submissions/${submissionId}/grade`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { grade: 100 },
    });
    expect(byStudent.statusCode).toBe(403);

    const ok = await app.inject({
      method: "POST",
      url: `/api/submissions/${submissionId}/grade`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { grade: 95, feedback: "Better" },
    });
    expect(ok.statusCode).toBe(200);
  });

  it("shows the student their grade on the assignment list", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/assignments`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(res.statusCode).toBe(200);
    const assignment = res.json().assignments.find((a: { id: string }) => a.id === assignmentId);
    expect(assignment.mySubmission.grade).toBe("95.00");
  });

  it("aggregates deadlines into the unified calendar", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/calendar",
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(res.statusCode).toBe(200);
    const items = res.json().items as { kind: string; courseCode: string }[];
    expect(items.some((i) => i.kind === "deadline" && i.courseCode === courseCode)).toBe(true);
  });

  it("keeps course content behind enrollment", async () => {
    const outsider = await register(`outsider.${run}@eui.edu.eg`, "Out Sider");
    const res = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/announcements`,
      headers: { authorization: `Bearer ${outsider.token}` },
    });
    expect(res.statusCode).toBe(403);
  });
});
