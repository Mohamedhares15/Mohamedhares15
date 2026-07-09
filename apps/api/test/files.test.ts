/**
 * Integration: file upload and authenticated download for course materials.
 * Needs DATABASE_URL. Uploads go to a temp STORAGE_DIR.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { users } from "../src/db/schema";

const dbUrl = process.env.DATABASE_URL;
const run = `f${Date.now().toString(36)}`;
const PASSWORD = "integration-test-pass-1";

const BOUNDARY = "----euitestboundary";
function multipartBody(title: string, fileName: string, content: string): string {
  return [
    `--${BOUNDARY}`,
    'Content-Disposition: form-data; name="title"',
    "",
    title,
    `--${BOUNDARY}`,
    `Content-Disposition: form-data; name="file"; filename="${fileName}"`,
    "Content-Type: text/plain",
    "",
    content,
    `--${BOUNDARY}--`,
    "",
  ].join("\r\n");
}

describe.skipIf(!dbUrl)("material files", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profToken: string;
  let studentToken: string;
  let outsiderToken: string;
  let courseId: string;
  let materialId: string;

  beforeAll(async () => {
    const storageDir = mkdtempSync(join(tmpdir(), "eui-storage-"));
    app = await buildApp(
      loadConfig({ ...process.env, NODE_ENV: "test", STORAGE_DIR: storageDir }),
    );

    const prof = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `prof.${run}@eui.edu.eg`, fullName: "File Prof", password: PASSWORD },
    });
    profToken = prof.json().token;
    await app.db.update(users).set({ role: "professor" }).where(eq(users.id, prof.json().user.id));

    const student = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `stud.${run}@eui.edu.eg`, fullName: "File Student", password: PASSWORD },
    });
    studentToken = student.json().token;

    const outsider = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `out.${run}@eui.edu.eg`, fullName: "Out Sider", password: PASSWORD },
    });
    outsiderToken = outsider.json().token;

    const code = `FIL${String(Date.now() % 1000).padStart(3, "0")}`;
    const course = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${profToken}` },
      payload: { code, titleEn: "Files Course", titleAr: "مقرر الملفات", term: `T-${run}` },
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

  it("staff uploads a file; students cannot", async () => {
    const denied = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/materials/upload`,
      headers: {
        authorization: `Bearer ${studentToken}`,
        "content-type": `multipart/form-data; boundary=${BOUNDARY}`,
      },
      payload: multipartBody("Nope", "x.txt", "nope"),
    });
    expect(denied.statusCode).toBe(403);

    const uploaded = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/materials/upload`,
      headers: {
        authorization: `Bearer ${profToken}`,
        "content-type": `multipart/form-data; boundary=${BOUNDARY}`,
      },
      payload: multipartBody("Lecture 1 notes", "lecture-1.txt", "SQL is a declarative language."),
    });
    expect(uploaded.statusCode).toBe(201);
    const material = uploaded.json().material;
    materialId = material.id;
    expect(material.kind).toBe("file");
    expect(material.fileName).toBe("lecture-1.txt");
    expect(material.sizeBytes).toBeGreaterThan(0);
  });

  it("an enrolled student downloads the exact bytes back", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/materials/${materialId}/download`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toContain("lecture-1.txt");
    expect(res.body).toBe("SQL is a declarative language.");
  });

  it("keeps files behind enrollment and authentication", async () => {
    const anonymous = await app.inject({
      method: "GET",
      url: `/api/materials/${materialId}/download`,
    });
    expect(anonymous.statusCode).toBe(401);

    const outsider = await app.inject({
      method: "GET",
      url: `/api/materials/${materialId}/download`,
      headers: { authorization: `Bearer ${outsiderToken}` },
    });
    expect(outsider.statusCode).toBe(403);
  });

  it("lists the file with metadata alongside link materials", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/materials`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(res.statusCode).toBe(200);
    const file = res.json().materials.find((m: { id: string }) => m.id === materialId);
    expect(file.kind).toBe("file");
    expect(file.sizeBytes).toBeGreaterThan(0);
  });

  it("refuses to download a link material as a file", async () => {
    const link = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/materials`,
      headers: { authorization: `Bearer ${profToken}` },
      payload: { title: "Docs", kind: "link", url: "https://example.com/docs" },
    });
    expect(link.statusCode).toBe(201);
    const res = await app.inject({
      method: "GET",
      url: `/api/materials/${link.json().material.id}/download`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(res.statusCode).toBe(400);
  });
});
