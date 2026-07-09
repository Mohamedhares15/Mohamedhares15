import type { FastifyInstance } from "fastify";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import {
  assignments,
  courseEvents,
  courses,
  enrollments,
  quizzes,
} from "../db/schema";
import { detectCollisions, type LoadItem } from "../lib/airtraffic";

const HORIZON_DAYS = 60;

/**
 * Role-scoped radar:
 * - Staff see collisions touching THEIR courses, computed across every other
 *   course their students are enrolled in — the cross-course visibility no
 *   individual professor has today (proposal §5.4).
 * - Students see clashes among their own courses.
 */
export async function airtrafficRoutes(app: FastifyInstance) {
  app.get("/airtraffic/collisions", { onRequest: [app.authenticate] }, async (request) => {
    const mine = await app.db
      .select()
      .from(enrollments)
      .where(eq(enrollments.userId, request.user.sub));
    if (mine.length === 0) return { collisions: [] };

    const myCourseIds = mine.map((e) => e.courseId);
    const isStaff = mine.some((e) => e.courseRole === "instructor" || e.courseRole === "ta");

    let relevantCourseIds: string[];
    let enrollmentPairs: { studentId: string; courseId: string }[];

    if (isStaff) {
      // My students, then every course those students take.
      const myStudents = await app.db
        .select({ studentId: enrollments.userId })
        .from(enrollments)
        .where(
          and(
            inArray(enrollments.courseId, myCourseIds),
            eq(enrollments.courseRole, "student"),
          ),
        );
      const studentIds = [...new Set(myStudents.map((s) => s.studentId))];
      const theirEnrollments =
        studentIds.length > 0
          ? await app.db
              .select({ studentId: enrollments.userId, courseId: enrollments.courseId })
              .from(enrollments)
              .where(
                and(
                  inArray(enrollments.userId, studentIds),
                  eq(enrollments.courseRole, "student"),
                ),
              )
          : [];
      enrollmentPairs = theirEnrollments;
      relevantCourseIds = [
        ...new Set([...myCourseIds, ...theirEnrollments.map((e) => e.courseId)]),
      ];
    } else {
      relevantCourseIds = myCourseIds;
      enrollmentPairs = myCourseIds.map((courseId) => ({
        studentId: request.user.sub,
        courseId,
      }));
    }

    const now = new Date();
    const horizon = new Date(now.getTime() + HORIZON_DAYS * 86400_000);
    const courseRows = await app.db
      .select({ id: courses.id, code: courses.code })
      .from(courses)
      .where(inArray(courses.id, relevantCourseIds));
    const codeByCourse = new Map(courseRows.map((c) => [c.id, c.code]));

    const [assignmentRows, quizRows, examRows] = await Promise.all([
      app.db
        .select()
        .from(assignments)
        .where(
          and(
            inArray(assignments.courseId, relevantCourseIds),
            eq(assignments.published, true),
            gte(assignments.dueAt, now),
            lte(assignments.dueAt, horizon),
          ),
        ),
      app.db
        .select()
        .from(quizzes)
        .where(
          and(
            inArray(quizzes.courseId, relevantCourseIds),
            eq(quizzes.published, true),
            gte(quizzes.closesAt, now),
            lte(quizzes.closesAt, horizon),
          ),
        ),
      app.db
        .select()
        .from(courseEvents)
        .where(
          and(
            inArray(courseEvents.courseId, relevantCourseIds),
            eq(courseEvents.kind, "exam"),
            gte(courseEvents.startsAt, now),
            lte(courseEvents.startsAt, horizon),
          ),
        ),
    ]);

    const items: LoadItem[] = [
      ...assignmentRows.map((a) => ({
        id: a.id,
        courseId: a.courseId,
        courseCode: codeByCourse.get(a.courseId) ?? "",
        title: a.title,
        kind: "assignment" as const,
        at: a.dueAt,
      })),
      ...quizRows.map((q) => ({
        id: q.id,
        courseId: q.courseId,
        courseCode: codeByCourse.get(q.courseId) ?? "",
        title: q.title,
        kind: "quiz" as const,
        at: q.closesAt,
      })),
      ...examRows.map((e) => ({
        id: e.id,
        courseId: e.courseId,
        courseCode: codeByCourse.get(e.courseId) ?? "",
        title: e.title,
        kind: "exam" as const,
        at: e.startsAt,
      })),
    ];

    const collisions = detectCollisions({
      items,
      enrollmentPairs,
      requireCourseIds: new Set(myCourseIds),
    });

    return { collisions };
  });
}
