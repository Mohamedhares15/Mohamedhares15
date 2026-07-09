import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { notifications } from "../db/schema";

const readSchema = z.object({
  /** Specific notification ids; omit to mark everything read. */
  ids: z.array(z.string().uuid()).optional(),
});

export async function notificationRoutes(app: FastifyInstance) {
  app.get("/notifications", { onRequest: [app.authenticate] }, async (request) => {
    const [items, unreadRows] = await Promise.all([
      app.db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, request.user.sub))
        .orderBy(desc(notifications.createdAt))
        .limit(50),
      app.db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.userId, request.user.sub), isNull(notifications.readAt))),
    ]);
    return { notifications: items, unread: unreadRows.length };
  });

  app.post("/notifications/read", { onRequest: [app.authenticate] }, async (request) => {
    const input = readSchema.parse(request.body ?? {});
    const own = eq(notifications.userId, request.user.sub);
    await app.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        input.ids && input.ids.length > 0
          ? and(own, inArray(notifications.id, input.ids), isNull(notifications.readAt))
          : and(own, isNull(notifications.readAt)),
      );
    return { ok: true };
  });
}
