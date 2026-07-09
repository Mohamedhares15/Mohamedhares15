import type { FastifyInstance } from "fastify";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  createQuizSchema,
  submitQuizSchema,
  type StudentQuestion,
  type QuizQuestionInput,
} from "@eui/shared";
import {
  courses,
  learningOutcomes,
  quizAttempts,
  quizOutcomes,
  quizQuestions,
  quizzes,
  users,
} from "../db/schema";
import { canAuthor, requireEnrolled } from "../lib/access";
import { markQuiz, type QuestionConfig } from "../lib/marking";
import { notifyCourse } from "../lib/notify";
import {
  analyzeSimilarity,
  buildLayout,
  displayOptions,
  identityLayout,
  toCanonicalAnswers,
  type AttemptLayout,
  type IntegrityAttempt,
} from "../lib/integrity";

const idParam = z.object({ id: z.string().uuid() });

/** Grace period on top of the deadline for network latency. */
const SUBMIT_GRACE_MS = 30_000;

function toConfig(q: QuizQuestionInput): QuestionConfig {
  switch (q.kind) {
    case "mcq":
      return { options: q.options, correctIndex: q.correctIndex };
    case "multi":
      return { options: q.options, correctIndices: q.correctIndices };
    case "true_false":
      return { correctAnswer: q.correctAnswer };
    case "short_answer":
      return { acceptedAnswers: q.acceptedAnswers };
  }
}

/** Serve exactly the attempt's layout: its questions, in its order, with its
 *  option permutation — and never the answer key (proposal §5.2). */
function serveQuestions(
  rows: (typeof quizQuestions.$inferSelect)[],
  layout: AttemptLayout,
): StudentQuestion[] {
  const byId = new Map(rows.map((q) => [q.id, q]));
  return layout.questionIds
    .map((questionId, index) => {
      const question = byId.get(questionId);
      if (!question) return null;
      return {
        id: question.id,
        kind: question.kind,
        prompt: question.prompt,
        options: displayOptions(layout, question),
        points: question.points,
        position: index,
      };
    })
    .filter((q): q is StudentQuestion => q !== null);
}

function layoutOf(
  attempt: typeof quizAttempts.$inferSelect,
  rows: (typeof quizQuestions.$inferSelect)[],
): AttemptLayout {
  return (attempt.layout as AttemptLayout | null) ?? identityLayout(rows);
}

function attemptDeadline(
  quiz: typeof quizzes.$inferSelect,
  attempt: typeof quizAttempts.$inferSelect,
): Date {
  const byLimit = quiz.timeLimitMinutes
    ? attempt.startedAt.getTime() + quiz.timeLimitMinutes * 60_000
    : Infinity;
  return new Date(Math.min(byLimit, quiz.closesAt.getTime()));
}

export async function quizRoutes(app: FastifyInstance) {
  app.get("/courses/:id/quizzes", { onRequest: [app.authenticate] }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
    if (!enrollment) return;

    const isStaff = canAuthor(enrollment);
    const list = await app.db
      .select()
      .from(quizzes)
      .where(
        isStaff
          ? eq(quizzes.courseId, id)
          : and(eq(quizzes.courseId, id), eq(quizzes.published, true)),
      )
      .orderBy(quizzes.closesAt);

    const mine =
      list.length > 0
        ? await app.db
            .select()
            .from(quizAttempts)
            .where(
              and(
                eq(quizAttempts.studentId, request.user.sub),
                inArray(
                  quizAttempts.quizId,
                  list.map((quiz) => quiz.id),
                ),
              ),
            )
        : [];
    const mineByQuiz = new Map(mine.map((a) => [a.quizId, a]));

    return reply.send({
      quizzes: list.map((quiz) => {
        const attempt = mineByQuiz.get(quiz.id);
        return {
          id: quiz.id,
          title: quiz.title,
          description: quiz.description,
          opensAt: quiz.opensAt,
          closesAt: quiz.closesAt,
          timeLimitMinutes: quiz.timeLimitMinutes,
          published: quiz.published,
          myAttempt: attempt
            ? {
                id: attempt.id,
                startedAt: attempt.startedAt,
                submittedAt: attempt.submittedAt,
                score: attempt.score,
                maxScore: attempt.maxScore,
              }
            : null,
        };
      }),
    });
  });

  app.post("/courses/:id/quizzes", { onRequest: [app.authenticate] }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
    if (!enrollment) return;
    if (!canAuthor(enrollment)) {
      return reply.code(403).send({ error: "Only course staff can create quizzes" });
    }

    const input = createQuizSchema.parse(request.body);
    if (input.opensAt && input.opensAt >= input.closesAt) {
      return reply.code(400).send({ error: "opensAt must be before closesAt" });
    }

    const quiz = await app.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(quizzes)
        .values({
          courseId: id,
          title: input.title,
          description: input.description,
          opensAt: input.opensAt ?? null,
          closesAt: input.closesAt,
          timeLimitMinutes: input.timeLimitMinutes,
          questionsPerAttempt: input.questionsPerAttempt,
          createdBy: request.user.sub,
        })
        .returning();
      await tx.insert(quizQuestions).values(
        input.questions.map((q, position) => ({
          quizId: inserted[0]!.id,
          position,
          kind: q.kind,
          prompt: q.prompt,
          config: toConfig(q),
          points: q.points,
        })),
      );
      // Accreditation groundwork: outcomes attach at creation time, like
      // assignments (proposal §5.3).
      for (const outcomeCode of input.outcomeCodes) {
        const existing = await tx
          .select()
          .from(learningOutcomes)
          .where(
            and(eq(learningOutcomes.courseId, id), eq(learningOutcomes.code, outcomeCode)),
          )
          .limit(1);
        const outcome =
          existing[0] ??
          (
            await tx
              .insert(learningOutcomes)
              .values({ courseId: id, code: outcomeCode })
              .returning()
          )[0]!;
        await tx
          .insert(quizOutcomes)
          .values({ quizId: inserted[0]!.id, outcomeId: outcome.id })
          .onConflictDoNothing();
      }
      return inserted[0]!;
    });

    const course = (await app.db.select().from(courses).where(eq(courses.id, id)).limit(1))[0];
    await notifyCourse({ db: app.db, mailer: app.mailer, log: app.log }, id, request.user.sub, {
      kind: "quiz",
      title: `${course?.code ?? ""}: ${quiz.title}`,
      body: quiz.closesAt.toISOString(),
    });

    return reply.code(201).send({ quiz });
  });

  // Start (or resume) an attempt. Questions are only ever served from here,
  // after the window checks, and never include the answer key.
  app.post(
    "/quizzes/:id/attempts",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const quiz = (await app.db.select().from(quizzes).where(eq(quizzes.id, id)).limit(1))[0];
      if (!quiz) return reply.code(404).send({ error: "Quiz not found" });

      const enrollment = await requireEnrolled(app.db, reply, quiz.courseId, request.user.sub);
      if (!enrollment) return;
      if (enrollment.courseRole !== "student") {
        return reply.code(403).send({ error: "Only students take quizzes" });
      }

      const now = new Date();
      if (!quiz.published) return reply.code(403).send({ error: "Quiz is not published" });
      if (quiz.opensAt && now < quiz.opensAt) {
        return reply.code(403).send({ error: "Quiz has not opened yet" });
      }
      if (now > quiz.closesAt) return reply.code(403).send({ error: "Quiz has closed" });

      const findExisting = async () =>
        (
          await app.db
            .select()
            .from(quizAttempts)
            .where(and(eq(quizAttempts.quizId, id), eq(quizAttempts.studentId, request.user.sub)))
            .limit(1)
        )[0];

      const questions = await app.db
        .select()
        .from(quizQuestions)
        .where(eq(quizQuestions.quizId, id));

      let existing = await findExisting();
      let attempt = existing;
      if (!attempt) {
        // Each attempt gets its own exam: question subset, question order,
        // and option order, fixed at start time (proposal §5.2).
        const layout = buildLayout(questions, quiz.questionsPerAttempt);
        const inserted = await app.db
          .insert(quizAttempts)
          .values({ quizId: id, studentId: request.user.sub, layout })
          .onConflictDoNothing()
          .returning();
        // Concurrent duplicate start (e.g. a double-fired client effect) loses
        // the insert race; resume the row the winner created.
        attempt = inserted[0] ?? (await findExisting());
        existing = inserted[0] ? undefined : attempt;
      }
      if (!attempt) return reply.code(500).send({ error: "Could not start attempt" });
      if (attempt.submittedAt) {
        return reply.code(409).send({ error: "You have already submitted this quiz" });
      }

      return reply.code(existing ? 200 : 201).send({
        attempt: { id: attempt.id, startedAt: attempt.startedAt },
        deadline: attemptDeadline(quiz, attempt).toISOString(),
        questions: serveQuestions(questions, layoutOf(attempt, questions)),
      });
    },
  );

  app.post(
    "/attempts/:id/submit",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const row = (
        await app.db
          .select({ attempt: quizAttempts, quiz: quizzes })
          .from(quizAttempts)
          .innerJoin(quizzes, eq(quizAttempts.quizId, quizzes.id))
          .where(eq(quizAttempts.id, id))
          .limit(1)
      )[0];
      if (!row) return reply.code(404).send({ error: "Attempt not found" });
      if (row.attempt.studentId !== request.user.sub) {
        return reply.code(403).send({ error: "Not your attempt" });
      }
      if (row.attempt.submittedAt) {
        return reply.code(409).send({ error: "Already submitted" });
      }

      const now = new Date();
      const deadline = attemptDeadline(row.quiz, row.attempt);
      if (now.getTime() > deadline.getTime() + SUBMIT_GRACE_MS) {
        return reply.code(403).send({ error: "Time is up for this attempt" });
      }

      const input = submitQuizSchema.parse(request.body);
      const questions = await app.db
        .select()
        .from(quizQuestions)
        .where(eq(quizQuestions.quizId, row.quiz.id));

      // Translate display-indexed answers back through the attempt's layout,
      // then mark against exactly the questions this attempt was served.
      const layout = layoutOf(row.attempt, questions);
      const servedIds = new Set(layout.questionIds);
      const servedQuestions = questions.filter((q) => servedIds.has(q.id));
      const canonicalAnswers = toCanonicalAnswers(layout, questions, input.answers);
      const result = markQuiz(servedQuestions, canonicalAnswers);

      await app.db
        .update(quizAttempts)
        .set({
          submittedAt: now,
          answers: canonicalAnswers,
          score: result.score.toFixed(2),
          maxScore: result.maxScore.toFixed(2),
        })
        .where(eq(quizAttempts.id, id));

      // Per-question correctness is returned, but not the answer key itself.
      return reply.send({
        score: result.score,
        maxScore: result.maxScore,
        perQuestion: result.perQuestion,
      });
    },
  );

  app.get(
    "/quizzes/:id/attempts",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const quiz = (await app.db.select().from(quizzes).where(eq(quizzes.id, id)).limit(1))[0];
      if (!quiz) return reply.code(404).send({ error: "Quiz not found" });

      const enrollment = await requireEnrolled(app.db, reply, quiz.courseId, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can view attempts" });
      }

      const rows = await app.db
        .select({
          id: quizAttempts.id,
          studentId: quizAttempts.studentId,
          studentName: users.fullName,
          startedAt: quizAttempts.startedAt,
          submittedAt: quizAttempts.submittedAt,
          score: quizAttempts.score,
          maxScore: quizAttempts.maxScore,
        })
        .from(quizAttempts)
        .innerJoin(users, eq(quizAttempts.studentId, users.id))
        .where(eq(quizAttempts.quizId, id))
        .orderBy(users.fullName);

      return reply.send({ attempts: rows });
    },
  );

  // Post-hoc answer-pattern analysis (proposal §5.2): flags improbable
  // similarity clusters for HUMAN review — it accuses nobody by itself.
  app.get(
    "/quizzes/:id/integrity",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const quiz = (await app.db.select().from(quizzes).where(eq(quizzes.id, id)).limit(1))[0];
      if (!quiz) return reply.code(404).send({ error: "Quiz not found" });

      const enrollment = await requireEnrolled(app.db, reply, quiz.courseId, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can run integrity analysis" });
      }

      const [questions, attemptRows] = await Promise.all([
        app.db.select().from(quizQuestions).where(eq(quizQuestions.quizId, id)),
        app.db
          .select({ attempt: quizAttempts, studentName: users.fullName })
          .from(quizAttempts)
          .innerJoin(users, eq(quizAttempts.studentId, users.id))
          .where(eq(quizAttempts.quizId, id)),
      ]);

      const submitted = attemptRows.filter((r) => r.attempt.submittedAt);
      const integrityAttempts: IntegrityAttempt[] = submitted.map(({ attempt, studentName }) => {
        const answers = (attempt.answers ?? {}) as IntegrityAttempt["answers"];
        const layout = layoutOf(attempt, questions);
        const served = layout.questionIds;
        const marks = markQuiz(
          questions.filter((q) => served.includes(q.id)),
          answers,
        );
        return {
          attemptId: attempt.id,
          studentId: attempt.studentId,
          studentName,
          answers,
          served,
          correct: Object.fromEntries(marks.perQuestion.map((p) => [p.questionId, p.correct])),
        };
      });

      const pairs = analyzeSimilarity(integrityAttempts);
      return reply.send({
        analyzedAttempts: integrityAttempts.length,
        flagged: pairs.filter((p) => p.flagged),
        pairs: pairs.slice(0, 50),
      });
    },
  );
}
