import type { FastifyInstance } from "fastify";
import { eq, inArray } from "drizzle-orm";
import type { CalendarItem } from "@eui/shared";
import { assignments, courseEvents, courses, enrollments, quizzes } from "../db/schema";

/**
 * The unified calendar from proposal Section 4: lectures, labs, exams, and
 * assignment deadlines across every course the user is enrolled in, in one
 * list. This same aggregate view is what Academic Air-Traffic Control
 * (Section 5.4) will later analyze for cross-course deadline collisions.
 */
export async function calendarRoutes(app: FastifyInstance) {
  app.get("/calendar", { onRequest: [app.authenticate] }, async (request) => {
    const myCourses = await app.db
      .select({ courseId: enrollments.courseId, code: courses.code })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(eq(enrollments.userId, request.user.sub));

    if (myCourses.length === 0) return { items: [] as CalendarItem[] };

    const courseIds = myCourses.map((c) => c.courseId);
    const codeByCourse = new Map(myCourses.map((c) => [c.courseId, c.code]));

    const [events, deadlines, quizRows] = await Promise.all([
      app.db.select().from(courseEvents).where(inArray(courseEvents.courseId, courseIds)),
      app.db.select().from(assignments).where(inArray(assignments.courseId, courseIds)),
      app.db.select().from(quizzes).where(inArray(quizzes.courseId, courseIds)),
    ]);

    const items: CalendarItem[] = [
      ...events.map((e) => ({
        id: e.id,
        courseId: e.courseId,
        courseCode: codeByCourse.get(e.courseId) ?? "",
        kind: e.kind,
        title: e.title,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt?.toISOString() ?? null,
      })),
      ...deadlines.map((a) => ({
        id: a.id,
        courseId: a.courseId,
        courseCode: codeByCourse.get(a.courseId) ?? "",
        kind: "deadline" as const,
        title: a.title,
        startsAt: a.dueAt.toISOString(),
        endsAt: null,
      })),
      ...quizRows
        .filter((q) => q.published)
        .map((q) => ({
          id: q.id,
          courseId: q.courseId,
          courseCode: codeByCourse.get(q.courseId) ?? "",
          kind: "deadline" as const,
          title: q.title,
          startsAt: q.closesAt.toISOString(),
          endsAt: null,
        })),
    ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));

    return { items };
  });
}
