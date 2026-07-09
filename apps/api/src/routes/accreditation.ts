import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { upsertOutcomesSchema } from "@eui/shared";
import {
  assignmentOutcomes,
  courses,
  learningOutcomes,
  quizOutcomes,
} from "../db/schema";
import { canAuthor, requireEnrolled } from "../lib/access";
import { computeAccreditationReport } from "../lib/accreditation";
import { buildGradebook } from "./gradebook";

const idParam = z.object({ id: z.string().uuid() });

export async function accreditationRoutes(app: FastifyInstance) {
  // Define/refine the course's learning outcomes (upsert by code).
  app.put("/courses/:id/outcomes", { onRequest: [app.authenticate] }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
    if (!enrollment) return;
    if (!canAuthor(enrollment)) {
      return reply.code(403).send({ error: "Only course staff can edit outcomes" });
    }

    const input = upsertOutcomesSchema.parse(request.body);
    for (const outcome of input.outcomes) {
      await app.db
        .insert(learningOutcomes)
        .values({ courseId: id, code: outcome.code, description: outcome.description })
        .onConflictDoUpdate({
          target: [learningOutcomes.courseId, learningOutcomes.code],
          set: { description: outcome.description },
        });
    }

    const outcomes = await app.db
      .select()
      .from(learningOutcomes)
      .where(eq(learningOutcomes.courseId, id))
      .orderBy(learningOutcomes.code);
    return reply.send({ outcomes });
  });

  // The course accreditation report, generated on demand (proposal §5.3:
  // "accreditation stops being an event and becomes a byproduct").
  app.get(
    "/courses/:id/accreditation/report",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can generate reports" });
      }

      const course = (await app.db.select().from(courses).where(eq(courses.id, id)).limit(1))[0];
      if (!course) return reply.code(404).send({ error: "Course not found" });

      const [outcomes, assignmentLinks, quizLinks, gradebook] = await Promise.all([
        app.db
          .select()
          .from(learningOutcomes)
          .where(eq(learningOutcomes.courseId, id))
          .orderBy(learningOutcomes.code),
        app.db.select().from(assignmentOutcomes),
        app.db.select().from(quizOutcomes),
        buildGradebook(app.db, id, course.assignmentWeightPct),
      ]);

      const outcomeIds = new Set(outcomes.map((o) => o.id));
      const links = new Map<string, string[]>();
      const link = (outcomeId: string, itemId: string) => {
        if (!outcomeIds.has(outcomeId)) return; // other courses' links
        links.set(outcomeId, [...(links.get(outcomeId) ?? []), itemId]);
      };
      for (const row of assignmentLinks) link(row.outcomeId, row.assignmentId);
      for (const row of quizLinks) link(row.outcomeId, row.quizId);

      const report = computeAccreditationReport({
        course: {
          code: course.code,
          titleEn: course.titleEn,
          titleAr: course.titleAr,
          term: course.term,
        },
        outcomes,
        items: gradebook.items,
        links,
        rows: gradebook.rows,
      });

      return reply.send({ report });
    },
  );
}
