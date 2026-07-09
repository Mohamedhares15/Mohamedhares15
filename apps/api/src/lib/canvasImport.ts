import AdmZip from "adm-zip";
import { XMLParser } from "fast-xml-parser";

/**
 * Parses a Canvas course export (IMS Common Cartridge, .imscc) into a plan of
 * things we can recreate (proposal §7: the pilot professors do nothing twice).
 *
 * Canvas exports vary between versions, so parsing is deliberately defensive
 * and works from several independent signals:
 *   - files under web_resources/            → file materials
 *   - wiki_content/*.html                   → page materials (HTML files)
 *   - folders with assignment_settings.xml  → assignments
 *   - manifest resources of type imsdt_*    → discussion topics → announcements
 *   - manifest resources mentioning qti/assessment → counted, not imported
 *
 * Built against the documented cartridge structure; validate against a real
 * EUI Canvas export during the pilot and extend as gaps appear (the report's
 * warnings are designed to surface exactly those gaps).
 */

export interface ImportedFile {
  fileName: string;
  title: string;
  mimeType: string;
  data: Buffer;
}

export interface ImportedAssignment {
  title: string;
  description: string;
  points: number;
  dueAt: Date | null;
}

export interface ImportedAnnouncement {
  title: string;
  body: string;
}

export interface CanvasImportPlan {
  files: ImportedFile[];
  pages: ImportedFile[];
  assignments: ImportedAssignment[];
  announcements: ImportedAnnouncement[];
  quizzesSkipped: number;
  warnings: string[];
}

const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  txt: "text/plain",
  html: "text/html",
  htm: "text/html",
  zip: "application/zip",
  csv: "text/csv",
};

export function mimeFor(fileName: string): string {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

/** Crude but dependable HTML → text for descriptions and announcement bodies. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function titleFromHtml(html: string, fallback: string): string {
  const match = /<title>([\s\S]*?)<\/title>/i.exec(html);
  const title = match?.[1] ? htmlToText(match[1]) : "";
  return title || fallback;
}

function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

function asArray<T>(value: unknown): T[] {
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]) as T[];
}

export function parseCanvasExport(zipBuffer: Buffer): CanvasImportPlan {
  const plan: CanvasImportPlan = {
    files: [],
    pages: [],
    assignments: [],
    announcements: [],
    quizzesSkipped: 0,
    warnings: [],
  };

  let zip: AdmZip;
  try {
    zip = new AdmZip(zipBuffer);
  } catch {
    throw new Error("Not a valid zip/.imscc file");
  }
  const entries = zip.getEntries().filter((e) => !e.isDirectory);
  const byName = new Map(entries.map((e) => [e.entryName, e]));

  const xml = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    removeNSPrefix: true,
  });

  // ---- Manifest (for discussion topics, quiz counting, and page titles) ----
  const manifestEntry = byName.get("imsmanifest.xml");
  interface ManifestResource {
    type: string;
    hrefs: string[];
  }
  const resources: ManifestResource[] = [];
  if (manifestEntry) {
    try {
      // fast-xml-parser returns untyped trees; keep the loose typing local.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const manifest = xml.parse(manifestEntry.getData().toString("utf8")) as any;
      for (const res of asArray<Record<string, unknown>>(
        manifest?.manifest?.resources?.resource,
      )) {
        const files = asArray<Record<string, unknown>>(res["file"]);
        resources.push({
          type: String(res["@_type"] ?? ""),
          hrefs: [
            ...(res["@_href"] ? [String(res["@_href"])] : []),
            ...files.map((f) => String(f["@_href"] ?? "")).filter(Boolean),
          ],
        });
      }
    } catch {
      plan.warnings.push("Could not parse imsmanifest.xml; falling back to folder structure only");
    }
  } else {
    plan.warnings.push("No imsmanifest.xml found; falling back to folder structure only");
  }

  // ---- Files: everything under web_resources/ ----
  for (const entry of entries) {
    if (!entry.entryName.startsWith("web_resources/")) continue;
    const fileName = baseName(entry.entryName);
    plan.files.push({
      fileName,
      title: fileName,
      mimeType: mimeFor(fileName),
      data: entry.getData(),
    });
  }

  // ---- Pages: wiki_content/*.html ----
  for (const entry of entries) {
    if (!/^wiki_content\/.+\.html?$/i.test(entry.entryName)) continue;
    const data = entry.getData();
    const fileName = baseName(entry.entryName);
    plan.pages.push({
      fileName,
      title: titleFromHtml(data.toString("utf8"), fileName.replace(/\.html?$/i, "")),
      mimeType: "text/html",
      data,
    });
  }

  // ---- Assignments: any folder with assignment_settings.xml ----
  for (const entry of entries) {
    if (!entry.entryName.endsWith("assignment_settings.xml")) continue;
    const folder = entry.entryName.slice(0, entry.entryName.lastIndexOf("/") + 1);
    try {
      const settings = xml.parse(entry.getData().toString("utf8"));
      const assignment = settings?.assignment ?? {};
      const title = String(assignment.title ?? "").trim() || `Imported assignment (${folder})`;

      const points = Number(assignment.points_possible);
      const rawDue = String(assignment.due_at ?? "").trim();
      const dueAt = rawDue && !Number.isNaN(Date.parse(rawDue)) ? new Date(rawDue) : null;

      // Description: the sibling HTML file in the assignment's folder.
      const descriptionEntry = entries.find(
        (e) => e.entryName.startsWith(folder) && /\.html?$/i.test(e.entryName),
      );
      const description = descriptionEntry
        ? htmlToText(descriptionEntry.getData().toString("utf8"))
        : "";

      plan.assignments.push({
        title,
        description,
        points: Number.isFinite(points) && points > 0 ? Math.round(points) : 100,
        dueAt,
      });
      if (!dueAt) {
        plan.warnings.push(`Assignment "${title}": no due date in export — set it after import`);
      }
    } catch {
      plan.warnings.push(`Could not parse ${entry.entryName}; assignment skipped`);
    }
  }

  // ---- Discussion topics → announcements; quizzes counted, not imported ----
  for (const resource of resources) {
    const type = resource.type.toLowerCase();
    if (type.includes("imsdt")) {
      const href = resource.hrefs.find((h) => byName.has(h));
      const entry = href ? byName.get(href) : undefined;
      if (!entry) continue;
      try {
        const topicDoc = xml.parse(entry.getData().toString("utf8"));
        const topic = topicDoc?.topic ?? {};
        const title = htmlToText(String(topic.title ?? "")) || "Imported announcement";
        const body = htmlToText(String(topic.text?.["#text"] ?? topic.text ?? ""));
        plan.announcements.push({ title, body: body || title });
      } catch {
        plan.warnings.push(`Could not parse discussion topic ${entry.entryName}; skipped`);
      }
    } else if (type.includes("assessment") || type.includes("qti")) {
      plan.quizzesSkipped += 1;
    }
  }
  if (plan.quizzesSkipped > 0) {
    plan.warnings.push(
      `${plan.quizzesSkipped} quiz(zes) in the export were not imported — rebuild them in the quiz builder`,
    );
  }

  return plan;
}
