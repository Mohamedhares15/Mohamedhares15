import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  createAssignmentSchema,
  gradeSubmissionSchema,
  submitAssignmentSchema,
} from "@eui/shared";
import {
  assignmentOutcomes,
  assignments,
  courses,
  learningOutcomes,
  submissions,
  users,
} from "../db/schema";
import { canAuthor, canGrade, requireEnrolled } from "../lib/access";
import { notifyCourse, notifyUser } from "../lib/notify";

const idParam = z.object({ id: z.string().uuid() });

export async function assignmentRoutes(app: FastifyInstance) {
  app.get(
    "/courses/:id/assignments",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;

      const list = await app.db
        .select()
        .from(assignments)
        .where(eq(assignments.courseId, id))
        .orderBy(assignments.dueAt);

      // Students see their own submission state next to each assignment.
      const mine =
        list.length > 0
          ? await app.db
              .select()
              .from(submissions)
              .where(
                and(
                  eq(submissions.studentId, request.user.sub),
                  inArray(
                    submissions.assignmentId,
                    list.map((a) => a.id),
                  ),
                ),
              )
          : [];
      const mineByAssignment = new Map(mine.map((s) => [s.assignmentId, s]));

      return reply.send({
        assignments: list.map((a) => {
          const submission = mineByAssignment.get(a.id);
          return {
            ...a,
            mySubmission: submission
              ? {
                  id: submission.id,
                  submittedAt: submission.submittedAt,
                  grade: submission.grade,
                  feedback: submission.feedback,
                }
              : null,
          };
        }),
      });
    },
  );

  app.post(
    "/courses/:id/assignments",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can create assignments" });
      }

      const input = createAssignmentSchema.parse(request.body);

      const created = await app.db.transaction(async (tx) => {
        const inserted = await tx
          .insert(assignments)
          .values({
            courseId: id,
            title: input.title,
            description: input.description,
            dueAt: input.dueAt,
            points: input.points,
            createdBy: request.user.sub,
          })
          .returning();
        const assignment = inserted[0]!;

        // Accreditation groundwork: outcomes are linked at creation time.
        for (const code of input.outcomeCodes) {
          const existing = await tx
            .select()
            .from(learningOutcomes)
            .where(and(eq(learningOutcomes.courseId, id), eq(learningOutcomes.code, code)))
            .limit(1);
          const outcome =
            existing[0] ??
            (await tx.insert(learningOutcomes).values({ courseId: id, code }).returning())[0]!;
          await tx
            .insert(assignmentOutcomes)
            .values({ assignmentId: assignment.id, outcomeId: outcome.id })
            .onConflictDoNothing();
        }
        return assignment;
      });

      const course = (
        await app.db.select().from(courses).where(eq(courses.id, id)).limit(1)
      )[0];
      await notifyCourse({ db: app.db, mailer: app.mailer, log: app.log }, id, request.user.sub, {
        kind: "assignment",
        title: `${course?.code ?? ""}: ${created.title}`,
        body: created.dueAt.toISOString(),
      });

      return reply.code(201).send({ assignment: created });
    },
  );

  app.post(
    "/assignments/:id/submissions",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const assignment = (
        await app.db.select().from(assignments).where(eq(assignments.id, id)).limit(1)
      )[0];
      if (!assignment) return reply.code(404).send({ error: "Assignment not found" });

      const enrollment = await requireEnrolled(
        app.db,
        reply,
        assignment.courseId,
        request.user.sub,
      );
      if (!enrollment) return;
      if (enrollment.courseRole !== "student") {
        return reply.code(403).send({ error: "Only students submit assignments" });
      }

      const input = submitAssignmentSchema.parse(request.body);
      // Resubmission replaces the content and clears any previous grade so a
      // stale mark can never sit next to newer work.
      const upserted = await app.db
        .insert(submissions)
        .values({ assignmentId: id, studentId: request.user.sub, content: input.content })
        .onConflictDoUpdate({
          target: [submissions.assignmentId, submissions.studentId],
          set: {
            content: input.content,
            submittedAt: new Date(),
            grade: null,
            feedback: null,
            gradedBy: null,
            gradedAt: null,
          },
        })
        .returning();

      const submission = upserted[0]!;
      const late = submission.submittedAt > assignment.dueAt;
      return reply.code(201).send({ submission, late });
    },
  );

  app.get(
    "/assignments/:id/submissions",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const assignment = (
        await app.db.select().from(assignments).where(eq(assignments.id, id)).limit(1)
      )[0];
      if (!assignment) return reply.code(404).send({ error: "Assignment not found" });

      const enrollment = await requireEnrolled(
        app.db,
        reply,
        assignment.courseId,
        request.user.sub,
      );
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can view all submissions" });
      }

      const rows = await app.db
        .select({
          id: submissions.id,
          studentId: submissions.studentId,
          studentName: users.fullName,
          content: submissions.content,
          submittedAt: submissions.submittedAt,
          grade: submissions.grade,
          feedback: submissions.feedback,
        })
        .from(submissions)
        .innerJoin(users, eq(submissions.studentId, users.id))
        .where(eq(submissions.assignmentId, id))
        .orderBy(desc(submissions.submittedAt));

      return reply.send({ submissions: rows });
    },
  );

  app.post(
    "/submissions/:id/grade",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const row = (
        await app.db
          .select({ submission: submissions, assignment: assignments })
          .from(submissions)
          .innerJoin(assignments, eq(submissions.assignmentId, assignments.id))
          .where(eq(submissions.id, id))
          .limit(1)
      )[0];
      if (!row) return reply.code(404).send({ error: "Submission not found" });

      const enrollment = await requireEnrolled(
        app.db,
        reply,
        row.assignment.courseId,
        request.user.sub,
      );
      if (!enrollment) return;
      if (!canGrade(enrollment)) {
        return reply.code(403).send({ error: "Only the course instructor can grade" });
      }

      const input = gradeSubmissionSchema.parse(request.body);
      if (input.grade > row.assignment.points) {
        return reply
          .code(400)
          .send({ error: `Grade cannot exceed ${row.assignment.points} points` });
      }

      const updated = await app.db
        .update(submissions)
        .set({
          grade: input.grade.toFixed(2),
          feedback: input.feedback,
          gradedBy: request.user.sub,
          gradedAt: new Date(),
        })
        .where(eq(submissions.id, id))
        .returning();

      const course = (
        await app.db
          .select()
          .from(courses)
          .where(eq(courses.id, row.assignment.courseId))
          .limit(1)
      )[0];
      await notifyUser(
        { db: app.db, mailer: app.mailer, log: app.log },
        row.assignment.courseId,
        row.submission.studentId,
        {
          kind: "grade",
          title: `${course?.code ?? ""}: ${row.assignment.title}`,
          body: `${input.grade}/${row.assignment.points}`,
        },
      );

      return reply.send({ submission: updated[0] });
    },
  );
}
