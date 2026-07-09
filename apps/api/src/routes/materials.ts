import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { createMaterialSchema } from "@eui/shared";
import { materials } from "../db/schema";
import { canAuthor, requireEnrolled } from "../lib/access";

const idParam = z.object({ id: z.string().uuid() });

function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[^\w.\-()؀-ۿ ]+/g, "_").slice(0, 200) || "file";
}

export async function materialRoutes(app: FastifyInstance) {
  app.get("/courses/:id/materials", { onRequest: [app.authenticate] }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
    if (!enrollment) return;

    const rows = await app.db
      .select({
        id: materials.id,
        title: materials.title,
        kind: materials.kind,
        url: materials.url,
        fileName: materials.fileName,
        sizeBytes: materials.sizeBytes,
        createdAt: materials.createdAt,
      })
      .from(materials)
      .where(eq(materials.courseId, id))
      .orderBy(desc(materials.createdAt));
    return reply.send({ materials: rows });
  });

  app.post("/courses/:id/materials", { onRequest: [app.authenticate] }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
    if (!enrollment) return;
    if (!canAuthor(enrollment)) {
      return reply.code(403).send({ error: "Only course staff can add materials" });
    }

    const input = createMaterialSchema.parse(request.body);
    const inserted = await app.db
      .insert(materials)
      .values({ courseId: id, createdBy: request.user.sub, ...input })
      .returning();
    return reply.code(201).send({ material: inserted[0] });
  });

  // File upload: multipart with a "file" part and an optional "title" field.
  app.post(
    "/courses/:id/materials/upload",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can add materials" });
      }

      const part = await request.file();
      if (!part) return reply.code(400).send({ error: "No file in request" });

      const fileName = safeFileName(part.filename ?? "file");
      const titleField = part.fields["title"];
      const title =
        titleField && "value" in titleField && typeof titleField.value === "string"
          ? titleField.value.trim() || fileName
          : fileName;

      const storageKey = `${id}/${randomUUID()}/${fileName}`;
      const { sizeBytes } = await app.storage.put(storageKey, part.file);

      if (part.file.truncated) {
        await app.storage.remove(storageKey);
        return reply.code(413).send({ error: "File exceeds the 50 MB limit" });
      }

      const inserted = await app.db
        .insert(materials)
        .values({
          courseId: id,
          createdBy: request.user.sub,
          title: title.slice(0, 300),
          kind: "file",
          storageKey,
          fileName,
          mimeType: part.mimetype,
          sizeBytes,
        })
        .returning();
      return reply.code(201).send({ material: inserted[0] });
    },
  );

  app.get(
    "/materials/:id/download",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const material = (
        await app.db.select().from(materials).where(eq(materials.id, id)).limit(1)
      )[0];
      if (!material) return reply.code(404).send({ error: "Material not found" });

      const enrollment = await requireEnrolled(
        app.db,
        reply,
        material.courseId,
        request.user.sub,
      );
      if (!enrollment) return;

      if (material.kind !== "file" || !material.storageKey) {
        return reply.code(400).send({ error: "This material is a link, not a file" });
      }

      const encoded = encodeURIComponent(material.fileName ?? "file");
      return reply
        .header("Content-Type", material.mimeType ?? "application/octet-stream")
        .header("Content-Disposition", `attachment; filename*=UTF-8''${encoded}`)
        .send(app.storage.createReadStream(material.storageKey));
    },
  );
}
