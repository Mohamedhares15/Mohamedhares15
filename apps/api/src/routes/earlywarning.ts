import type { FastifyInstance } from "fastify";
import { and, eq, inArray, isNotNull, lte } from "drizzle-orm";
import { z } from "zod";
import {
  assignments,
  attendanceRecords,
  attendanceSessions,
  courses,
  enrollments,
  quizAttempts,
  quizzes,
  submissions,
  users,
} from "../db/schema";
import { canAuthor, requireEnrolled } from "../lib/access";
import { computeEarlyWarnings, type StudentSignalsInput } from "../lib/earlywarning";
import { buildGradebook } from "./gradebook";

const idParam = z.object({ id: z.string().uuid() });

export async function earlyWarningRoutes(app: FastifyInstance) {
  app.get(
    "/courses/:id/early-warning",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can view early warnings" });
      }
      const course = (await app.db.select().from(courses).where(eq(courses.id, id)).limit(1))[0];
      if (!course) return reply.code(404).send({ error: "Course not found" });

      const now = new Date();
      const [students, pastDue, quizRows, endedSessions, gradebook] = await Promise.all([
        app.db
          .select({ id: users.id, name: users.fullName })
          .from(enrollments)
          .innerJoin(users, eq(enrollments.userId, users.id))
          .where(and(eq(enrollments.courseId, id), eq(enrollments.courseRole, "student")))
          .orderBy(users.fullName),
        app.db
          .select()
          .from(assignments)
          .where(
            and(
              eq(assignments.courseId, id),
              eq(assignments.published, true),
              lte(assignments.dueAt, now),
            ),
          ),
        app.db
          .select()
          .from(quizzes)
          .where(and(eq(quizzes.courseId, id), eq(quizzes.published, true)))
          .orderBy(quizzes.closesAt),
        app.db
          .select()
          .from(attendanceSessions)
          .where(and(eq(attendanceSessions.courseId, id), isNotNull(attendanceSessions.endedAt))),
        buildGradebook(app.db, id, course.assignmentWeightPct),
      ]);

      const [subRows, attemptRows, recordRows] = await Promise.all([
        pastDue.length > 0
          ? app.db
              .select()
              .from(submissions)
              .where(
                inArray(
                  submissions.assignmentId,
                  pastDue.map((a) => a.id),
                ),
              )
          : Promise.resolve([]),
        quizRows.length > 0
          ? app.db
              .select()
              .from(quizAttempts)
              .where(
                inArray(
                  quizAttempts.quizId,
                  quizRows.map((q) => q.id),
                ),
              )
          : Promise.resolve([]),
        endedSessions.length > 0
          ? app.db
              .select()
              .from(attendanceRecords)
              .where(
                inArray(
                  attendanceRecords.sessionId,
                  endedSessions.map((s) => s.id),
                ),
              )
          : Promise.resolve([]),
      ]);

      const submissionByStudentAssignment = new Map(
        subRows.map((s) => [`${s.studentId}:${s.assignmentId}`, s]),
      );
      const quizOrder = new Map(quizRows.map((q, index) => [q.id, index]));
      const totalByStudent = new Map(gradebook.rows.map((r) => [r.studentId, r.totalPct]));

      const inputs: StudentSignalsInput[] = students.map((student) => {
        const attempts = attemptRows
          .filter(
            (a) => a.studentId === student.id && a.submittedAt && a.score !== null && a.maxScore,
          )
          .sort((a, b) => (quizOrder.get(a.quizId) ?? 0) - (quizOrder.get(b.quizId) ?? 0));
        return {
          studentId: student.id,
          studentName: student.name,
          pastDueAssignments: pastDue.map((assignment) => ({
            dueAt: assignment.dueAt,
            submittedAt:
              submissionByStudentAssignment.get(`${student.id}:${assignment.id}`)?.submittedAt ??
              null,
          })),
          quizPcts: attempts.map((a) => (Number(a.score) / Number(a.maxScore)) * 100),
          attendance: {
            present: recordRows.filter((r) => r.studentId === student.id).length,
            totalEnded: endedSessions.length,
          },
          totalPct: totalByStudent.get(student.id) ?? null,
        };
      });

      return reply.send({ warnings: computeEarlyWarnings(inputs) });
    },
  );
}
