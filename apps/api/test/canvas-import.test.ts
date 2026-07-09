/**
 * Integration: importing a Canvas course export (.imscc). The fixture zip
 * mirrors the Common Cartridge layout Canvas produces: web_resources files,
 * wiki_content pages, assignment folders with assignment_settings.xml,
 * imsdt discussion topics, and a QTI assessment (counted, not imported).
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { users } from "../src/db/schema";
import { htmlToText } from "../src/lib/canvasImport";

const dbUrl = process.env.DATABASE_URL;
const run = `c${Date.now().toString(36)}`;
const PASSWORD = "integration-test-pass-1";
const BOUNDARY = "----euicanvasboundary";

export function buildFixtureImscc(): Buffer {
  const zip = new AdmZip();
  zip.addFile(
    "imsmanifest.xml",
    Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<manifest xmlns="http://www.imsglobal.org/xsd/imsccv1p1/imscp_v1p1" identifier="man1">
  <resources>
    <resource identifier="res_topic" type="imsdt_xmlv1p1">
      <file href="g111.xml"/>
    </resource>
    <resource identifier="res_quiz" type="imsqti_xmlv1p2/imscc_xmlv1p1/assessment" href="g222/g222.xml">
      <file href="g222/g222.xml"/>
    </resource>
    <resource identifier="res_pdf" type="webcontent" href="web_resources/slides/lecture1.pdf">
      <file href="web_resources/slides/lecture1.pdf"/>
    </resource>
  </resources>
</manifest>`),
  );
  zip.addFile("web_resources/slides/lecture1.pdf", Buffer.from("%PDF-1.4 fake pdf bytes"));
  zip.addFile(
    "wiki_content/course-syllabus.html",
    Buffer.from(
      "<html><head><title>Course Syllabus</title></head><body><p>Weekly plan.</p></body></html>",
    ),
  );
  zip.addFile(
    "g333/assignment_settings.xml",
    Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<assignment identifier="g333">
  <title>HW 1 — Normalization</title>
  <points_possible>50.0</points_possible>
  <due_at>2026-08-01T12:00:00Z</due_at>
</assignment>`),
  );
  zip.addFile(
    "g333/hw-1-normalization.html",
    Buffer.from("<html><body><p>Normalize the given schema to <b>3NF</b>.</p></body></html>"),
  );
  zip.addFile(
    "g111.xml",
    Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<topic xmlns="http://www.imsglobal.org/xsd/imsccv1p1/imsdt_v1p1">
  <title>Welcome to the course</title>
  <text texttype="text/html">&lt;p&gt;First lecture is Sunday at 10:00.&lt;/p&gt;</text>
</topic>`),
  );
  zip.addFile("g222/g222.xml", Buffer.from("<questestinterop></questestinterop>"));
  return zip.toBuffer();
}

function multipartZip(buf: Buffer): Buffer {
  const pre = Buffer.from(
    [
      `--${BOUNDARY}`,
      'Content-Disposition: form-data; name="file"; filename="export.imscc"',
      "Content-Type: application/zip",
      "",
      "",
    ].join("\r\n"),
  );
  const post = Buffer.from(`\r\n--${BOUNDARY}--\r\n`);
  return Buffer.concat([pre, buf, post]);
}

describe("htmlToText", () => {
  it("strips tags, decodes entities, keeps line structure", () => {
    expect(htmlToText("<p>Hello <b>world</b></p><p>Second &amp; third</p>")).toBe(
      "Hello world\nSecond & third",
    );
  });
});

describe.skipIf(!dbUrl)("canvas import", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let profToken: string;
  let studentToken: string;
  let courseId: string;

  beforeAll(async () => {
    const storageDir = mkdtempSync(join(tmpdir(), "eui-import-"));
    app = await buildApp(loadConfig({ ...process.env, NODE_ENV: "test", STORAGE_DIR: storageDir }));

    const prof = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `prof.${run}@eui.edu.eg`, fullName: "Import Prof", password: PASSWORD },
    });
    profToken = prof.json().token;
    await app.db.update(users).set({ role: "professor" }).where(eq(users.id, prof.json().user.id));

    const student = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `stud.${run}@eui.edu.eg`, fullName: "Import Student", password: PASSWORD },
    });
    studentToken = student.json().token;

    const code = `IMP${String(Date.now() % 1000).padStart(3, "0")}`;
    const course = await app.inject({
      method: "POST",
      url: "/api/courses",
      headers: { authorization: `Bearer ${profToken}` },
      payload: { code, titleEn: "Import Course", titleAr: "مقرر الاستيراد", term: `T-${run}` },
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

  it("students cannot import", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/import/canvas`,
      headers: {
        authorization: `Bearer ${studentToken}`,
        "content-type": `multipart/form-data; boundary=${BOUNDARY}`,
      },
      payload: multipartZip(buildFixtureImscc()),
    });
    expect(res.statusCode).toBe(403);
  });

  it("rejects a file that is not a zip", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/import/canvas`,
      headers: {
        authorization: `Bearer ${profToken}`,
        "content-type": `multipart/form-data; boundary=${BOUNDARY}`,
      },
      payload: multipartZip(Buffer.from("definitely not a zip")),
    });
    expect(res.statusCode).toBe(400);
  });

  it("imports files, pages, assignments, and announcements with a report", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/import/canvas`,
      headers: {
        authorization: `Bearer ${profToken}`,
        "content-type": `multipart/form-data; boundary=${BOUNDARY}`,
      },
      payload: multipartZip(buildFixtureImscc()),
    });
    expect(res.statusCode).toBe(201);
    const report = res.json().report;
    expect(report.files).toBe(1);
    expect(report.pages).toBe(1);
    expect(report.assignments).toBe(1);
    expect(report.announcements).toBe(1);
    expect(report.quizzesSkipped).toBe(1);
    expect(report.warnings.join(" ")).toContain("quiz");
  });

  it("imported content is visible and correct in the course", async () => {
    const materialsRes = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/materials`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    const materialList = materialsRes.json().materials as {
      title: string;
      kind: string;
      fileName: string;
    }[];
    expect(materialList.some((m) => m.fileName === "lecture1.pdf" && m.kind === "file")).toBe(true);
    expect(materialList.some((m) => m.title === "Course Syllabus")).toBe(true);

    const assignmentsRes = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/assignments`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    const assignment = assignmentsRes
      .json()
      .assignments.find((a: { title: string }) => a.title.startsWith("HW 1"));
    expect(assignment).toBeDefined();
    expect(assignment.points).toBe(50);
    expect(assignment.dueAt).toBe("2026-08-01T12:00:00.000Z");
    expect(assignment.description).toContain("3NF");

    const annRes = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/announcements`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    const announcement = annRes
      .json()
      .announcements.find((a: { title: string }) => a.title === "Welcome to the course");
    expect(announcement).toBeDefined();
    expect(announcement.body).toContain("First lecture is Sunday");

    // The imported pdf downloads back byte-identical.
    const pdf = materialList.find((m) => m.fileName === "lecture1.pdf") as { id?: string };
    const download = await app.inject({
      method: "GET",
      url: `/api/materials/${(pdf as { id: string }).id}/download`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(download.statusCode).toBe(200);
    expect(download.body).toBe("%PDF-1.4 fake pdf bytes");
  });
});
