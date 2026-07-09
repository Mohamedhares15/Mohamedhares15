import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { createAnnouncementSchema } from "@eui/shared";
import { announcements, courses, users } from "../db/schema";
import { canAuthor, requireEnrolled } from "../lib/access";
import { notifyCourse } from "../lib/notify";

const idParam = z.object({ id: z.string().uuid() });

export async function announcementRoutes(app: FastifyInstance) {
  app.get(
    "/courses/:id/announcements",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;

      const rows = await app.db
        .select({
          id: announcements.id,
          title: announcements.title,
          body: announcements.body,
          createdAt: announcements.createdAt,
          authorName: users.fullName,
        })
        .from(announcements)
        .innerJoin(users, eq(announcements.authorId, users.id))
        .where(eq(announcements.courseId, id))
        .orderBy(desc(announcements.createdAt));

      return reply.send({ announcements: rows });
    },
  );

  app.post(
    "/courses/:id/announcements",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can post announcements" });
      }

      const input = createAnnouncementSchema.parse(request.body);
      const inserted = await app.db
        .insert(announcements)
        .values({ courseId: id, authorId: request.user.sub, ...input })
        .returning();

      const course = (
        await app.db.select().from(courses).where(eq(courses.id, id)).limit(1)
      )[0];
      await notifyCourse({ db: app.db, mailer: app.mailer, log: app.log }, id, request.user.sub, {
        kind: "announcement",
        title: `${course?.code ?? ""}: ${input.title}`,
        body: input.body,
      });

      return reply.code(201).send({ announcement: inserted[0] });
    },
  );
}
