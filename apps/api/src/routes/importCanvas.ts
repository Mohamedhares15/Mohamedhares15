import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { announcements, assignments, materials } from "../db/schema";
import { canAuthor, requireEnrolled } from "../lib/access";
import { parseCanvasExport, type ImportedFile } from "../lib/canvasImport";

const idParam = z.object({ id: z.string().uuid() });

/** Imported assignments with no due date in the export get a visible
 *  placeholder 30 days out; the report tells the professor to adjust it. */
const FALLBACK_DUE_DAYS = 30;

export async function importCanvasRoutes(app: FastifyInstance) {
  app.post(
    "/courses/:id/import/canvas",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can import a course export" });
      }

      const part = await request.file({ limits: { fileSize: 200 * 1024 * 1024 } });
      if (!part) return reply.code(400).send({ error: "No file in request" });
      const zipBuffer = await part.toBuffer();

      let plan;
      try {
        plan = parseCanvasExport(zipBuffer);
      } catch (error) {
        return reply
          .code(400)
          .send({ error: error instanceof Error ? error.message : "Could not read the export" });
      }

      const storeFile = async (file: ImportedFile) => {
        const storageKey = `${id}/${randomUUID()}/${file.fileName}`;
        const { sizeBytes } = await app.storage.put(storageKey, Readable.from(file.data));
        await app.db.insert(materials).values({
          courseId: id,
          createdBy: request.user.sub,
          title: file.title.slice(0, 300),
          kind: "file",
          storageKey,
          fileName: file.fileName,
          mimeType: file.mimeType,
          sizeBytes,
        });
      };

      for (const file of plan.files) await storeFile(file);
      for (const page of plan.pages) await storeFile(page);

      if (plan.assignments.length > 0) {
        await app.db.insert(assignments).values(
          plan.assignments.map((a) => ({
            courseId: id,
            createdBy: request.user.sub,
            title: a.title.slice(0, 300),
            description: a.description,
            points: a.points,
            dueAt: a.dueAt ?? new Date(Date.now() + FALLBACK_DUE_DAYS * 86400_000),
          })),
        );
      }

      if (plan.announcements.length > 0) {
        await app.db.insert(announcements).values(
          plan.announcements.map((a) => ({
            courseId: id,
            authorId: request.user.sub,
            title: a.title.slice(0, 300),
            body: a.body,
          })),
        );
      }

      return reply.code(201).send({
        report: {
          files: plan.files.length,
          pages: plan.pages.length,
          assignments: plan.assignments.length,
          announcements: plan.announcements.length,
          quizzesSkipped: plan.quizzesSkipped,
          warnings: plan.warnings,
        },
      });
    },
  );
}
