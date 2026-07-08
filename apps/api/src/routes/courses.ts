import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { createCourseSchema, joinCourseSchema, type CourseSummary } from "@eui/shared";
import { courses, enrollments, learningOutcomes, users } from "../db/schema";
import { requireEnrolled } from "../lib/access";

const idParam = z.object({ id: z.string().uuid() });

export async function courseRoutes(app: FastifyInstance) {
  app.get("/courses", { onRequest: [app.authenticate] }, async (request) => {
    const rows = await app.db
      .select({
        id: courses.id,
        code: courses.code,
        titleEn: courses.titleEn,
        titleAr: courses.titleAr,
        term: courses.term,
        courseRole: enrollments.courseRole,
      })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(eq(enrollments.userId, request.user.sub))
      .orderBy(courses.code);
    return { courses: rows satisfies CourseSummary[] };
  });

  app.post("/courses", { onRequest: [app.authenticate] }, async (request, reply) => {
    const me = (
      await app.db.select().from(users).where(eq(users.id, request.user.sub)).limit(1)
    )[0];
    if (!me || !["professor", "coordinator", "admin"].includes(me.role)) {
      return reply.code(403).send({ error: "Only teaching staff can create courses" });
    }

    const input = createCourseSchema.parse(request.body);
    const code = input.code.replace(/\s+/g, "");

    const created = await app.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(courses)
        .values({
          code,
          titleEn: input.titleEn,
          titleAr: input.titleAr,
          description: input.description,
          term: input.term,
          createdBy: me.id,
        })
        .returning();
      const course = inserted[0]!;
      await tx.insert(enrollments).values({
        courseId: course.id,
        userId: me.id,
        courseRole: "instructor",
      });
      return course;
    });

    return reply.code(201).send({ course: created });
  });

  app.post("/courses/join", { onRequest: [app.authenticate] }, async (request, reply) => {
    const input = joinCourseSchema.parse(request.body);
    const code = input.code.replace(/\s+/g, "");

    const found = await app.db
      .select()
      .from(courses)
      .where(eq(courses.code, code))
      .orderBy(desc(courses.createdAt))
      .limit(1);
    const course = found[0];
    if (!course) return reply.code(404).send({ error: "No course with this code" });

    await app.db
      .insert(enrollments)
      .values({ courseId: course.id, userId: request.user.sub, courseRole: "student" })
      .onConflictDoNothing();

    return reply.code(201).send({ course });
  });

  app.get("/courses/:id", { onRequest: [app.authenticate] }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
    if (!enrollment) return;

    const course = (await app.db.select().from(courses).where(eq(courses.id, id)).limit(1))[0];
    if (!course) return reply.code(404).send({ error: "Course not found" });

    const outcomes = await app.db
      .select()
      .from(learningOutcomes)
      .where(eq(learningOutcomes.courseId, id))
      .orderBy(learningOutcomes.code);

    return reply.send({ course, courseRole: enrollment.courseRole, outcomes });
  });
}
