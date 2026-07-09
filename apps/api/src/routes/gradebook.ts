import type { FastifyInstance } from "fastify";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { updateCourseWeightsSchema } from "@eui/shared";
import {
  assignments,
  courses,
  enrollments,
  quizAttempts,
  quizQuestions,
  quizzes,
  submissions,
  users,
} from "../db/schema";
import { canGrade, requireEnrolled, type Enrollment } from "../lib/access";
import {
  computeGradebook,
  gradebookToCsv,
  type GradebookItemDef,
  type GradebookStudent,
} from "../lib/gradebook";
import type { Db } from "../db/client";

const idParam = z.object({ id: z.string().uuid() });

export async function buildGradebook(db: Db, courseId: string, assignmentWeightPct: number) {
  const studentRows = await db
    .select({ id: users.id, name: users.fullName, email: users.email })
    .from(enrollments)
    .innerJoin(users, eq(enrollments.userId, users.id))
    .where(and(eq(enrollments.courseId, courseId), eq(enrollments.courseRole, "student")))
    .orderBy(users.fullName);
  const students: GradebookStudent[] = studentRows;

  const assignmentRows = await db
    .select()
    .from(assignments)
    .where(and(eq(assignments.courseId, courseId), eq(assignments.published, true)))
    .orderBy(assignments.dueAt);

  const quizRows = await db
    .select({ id: quizzes.id, title: quizzes.title, closesAt: quizzes.closesAt })
    .from(quizzes)
    .where(and(eq(quizzes.courseId, courseId), eq(quizzes.published, true)))
    .orderBy(quizzes.closesAt);

  const quizPoints = new Map<string, number>();
  if (quizRows.length > 0) {
    const sums = await db
      .select({
        quizId: quizQuestions.quizId,
        points: sql<string>`sum(${quizQuestions.points})`,
      })
      .from(quizQuestions)
      .where(
        inArray(
          quizQuestions.quizId,
          quizRows.map((q) => q.id),
        ),
      )
      .groupBy(quizQuestions.quizId);
    for (const row of sums) quizPoints.set(row.quizId, Number(row.points));
  }

  const items: GradebookItemDef[] = [
    ...assignmentRows.map((a) => ({
      itemId: a.id,
      itemType: "assignment" as const,
      title: a.title,
      points: a.points,
    })),
    ...quizRows.map((q) => ({
      itemId: q.id,
      itemType: "quiz" as const,
      title: q.title,
      points: quizPoints.get(q.id) ?? 0,
    })),
  ];

  const earned = new Map<string, Map<string, number | "pending">>();
  const put = (studentId: string, itemId: string, value: number | "pending") => {
    let inner = earned.get(studentId);
    if (!inner) {
      inner = new Map();
      earned.set(studentId, inner);
    }
    inner.set(itemId, value);
  };

  if (assignmentRows.length > 0) {
    const subs = await db
      .select()
      .from(submissions)
      .where(
        inArray(
          submissions.assignmentId,
          assignmentRows.map((a) => a.id),
        ),
      );
    for (const sub of subs) {
      put(
        sub.studentId,
        sub.assignmentId,
        sub.grade === null ? "pending" : Number(sub.grade),
      );
    }
  }

  if (quizRows.length > 0) {
    const attempts = await db
      .select()
      .from(quizAttempts)
      .where(
        inArray(
          quizAttempts.quizId,
          quizRows.map((q) => q.id),
        ),
      );
    for (const attempt of attempts) {
      // Auto-marked on submission; an unsubmitted attempt is "not attempted".
      if (attempt.submittedAt && attempt.score !== null) {
        put(attempt.studentId, attempt.quizId, Number(attempt.score));
      }
    }
  }

  return { rows: computeGradebook({ students, items, earned, assignmentWeightPct }), items };
}

async function loadCourse(db: Db, courseId: string) {
  return (await db.select().from(courses).where(eq(courses.id, courseId)).limit(1))[0];
}

function staffView(enrollment: Enrollment): boolean {
  return enrollment.courseRole === "instructor" || enrollment.courseRole === "ta";
}

export async function gradebookRoutes(app: FastifyInstance) {
  app.get("/courses/:id/gradebook", { onRequest: [app.authenticate] }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
    if (!enrollment) return;
    const course = await loadCourse(app.db, id);
    if (!course) return reply.code(404).send({ error: "Course not found" });

    const { rows, items } = await buildGradebook(app.db, id, course.assignmentWeightPct);

    if (staffView(enrollment)) {
      return reply.send({ assignmentWeightPct: course.assignmentWeightPct, items, rows });
    }
    // Students see exactly one row: their own.
    return reply.send({
      assignmentWeightPct: course.assignmentWeightPct,
      items,
      rows: rows.filter((row) => row.studentId === request.user.sub),
    });
  });

  app.get(
    "/courses/:id/gradebook.csv",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;
      if (!staffView(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can export the gradebook" });
      }
      const course = await loadCourse(app.db, id);
      if (!course) return reply.code(404).send({ error: "Course not found" });

      const { rows, items } = await buildGradebook(app.db, id, course.assignmentWeightPct);
      return reply
        .header("Content-Type", "text/csv; charset=utf-8")
        .header(
          "Content-Disposition",
          `attachment; filename="gradebook-${course.code}-${course.term.replace(/\s+/g, "-")}.csv"`,
        )
        .send(gradebookToCsv(rows, items));
    },
  );

  app.patch("/courses/:id/weights", { onRequest: [app.authenticate] }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
    if (!enrollment) return;
    if (!canGrade(enrollment)) {
      return reply.code(403).send({ error: "Only the course instructor can change weights" });
    }

    const input = updateCourseWeightsSchema.parse(request.body);
    const updated = await app.db
      .update(courses)
      .set({ assignmentWeightPct: input.assignmentWeightPct })
      .where(eq(courses.id, id))
      .returning();
    return reply.send({ course: updated[0] });
  });
}
