import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { createMaterialSchema } from "@eui/shared";
import { materials } from "../db/schema";
import { canAuthor, requireEnrolled } from "../lib/access";

const idParam = z.object({ id: z.string().uuid() });

export async function materialRoutes(app: FastifyInstance) {
  app.get("/courses/:id/materials", { onRequest: [app.authenticate] }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
    if (!enrollment) return;

    const rows = await app.db
      .select()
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
}
