import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import {
  attendanceRecords,
  attendanceSessions,
  enrollments,
  users,
} from "../db/schema";
import { canAuthor, requireEnrolled } from "../lib/access";
import {
  currentCode,
  DEFAULT_INTERVAL_SECONDS,
  newSessionSecret,
  verifyCode,
} from "../lib/attendanceCode";

const idParam = z.object({ id: z.string().uuid() });
const startSchema = z.object({
  intervalSeconds: z.number().int().min(5).max(60).default(DEFAULT_INTERVAL_SECONDS),
});
const checkinSchema = z.object({ code: z.string().min(1).max(20) });

/** Public shape: everything except the secret. */
function toPublicSession(s: typeof attendanceSessions.$inferSelect) {
  return {
    id: s.id,
    courseId: s.courseId,
    intervalSeconds: s.intervalSeconds,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
  };
}

export async function attendanceRoutes(app: FastifyInstance) {
  // Professor taps "start lecture" (proposal §5.1).
  app.post(
    "/courses/:id/attendance/sessions",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can start attendance" });
      }

      const input = startSchema.parse(request.body ?? {});
      const active = await app.db
        .select({ id: attendanceSessions.id })
        .from(attendanceSessions)
        .where(and(eq(attendanceSessions.courseId, id), isNull(attendanceSessions.endedAt)))
        .limit(1);
      if (active.length > 0) {
        return reply.code(409).send({ error: "An attendance session is already running" });
      }

      const inserted = await app.db
        .insert(attendanceSessions)
        .values({
          courseId: id,
          startedBy: request.user.sub,
          secret: newSessionSecret(),
          intervalSeconds: input.intervalSeconds,
        })
        .returning();
      return reply.code(201).send({ session: toPublicSession(inserted[0]!) });
    },
  );

  // The professor's device polls this to display/broadcast the rotating code.
  app.get(
    "/attendance/sessions/:id/code",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const session = (
        await app.db.select().from(attendanceSessions).where(eq(attendanceSessions.id, id)).limit(1)
      )[0];
      if (!session) return reply.code(404).send({ error: "Session not found" });

      const enrollment = await requireEnrolled(app.db, reply, session.courseId, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can read the code" });
      }
      if (session.endedAt) return reply.code(409).send({ error: "Session has ended" });

      return reply.send(currentCode(session.secret, Date.now(), session.intervalSeconds));
    },
  );

  // Students check in with the code currently on display.
  app.post(
    "/attendance/sessions/:id/checkin",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const session = (
        await app.db.select().from(attendanceSessions).where(eq(attendanceSessions.id, id)).limit(1)
      )[0];
      if (!session) return reply.code(404).send({ error: "Session not found" });

      const enrollment = await requireEnrolled(app.db, reply, session.courseId, request.user.sub);
      if (!enrollment) return;
      if (enrollment.courseRole !== "student") {
        return reply.code(403).send({ error: "Only students check in" });
      }
      if (session.endedAt) {
        return reply.code(403).send({ error: "Attendance has closed for this lecture" });
      }

      const input = checkinSchema.parse(request.body);
      if (!verifyCode(session.secret, input.code, Date.now(), session.intervalSeconds)) {
        return reply.code(400).send({ error: "Wrong or expired code — read the current one" });
      }

      const inserted = await app.db
        .insert(attendanceRecords)
        .values({ sessionId: id, studentId: request.user.sub })
        .onConflictDoNothing()
        .returning();

      return reply
        .code(inserted.length > 0 ? 201 : 200)
        .send({ present: true, already: inserted.length === 0 });
    },
  );

  app.post(
    "/attendance/sessions/:id/end",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const session = (
        await app.db.select().from(attendanceSessions).where(eq(attendanceSessions.id, id)).limit(1)
      )[0];
      if (!session) return reply.code(404).send({ error: "Session not found" });

      const enrollment = await requireEnrolled(app.db, reply, session.courseId, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can end attendance" });
      }
      if (session.endedAt) return reply.code(409).send({ error: "Session already ended" });

      const updated = await app.db
        .update(attendanceSessions)
        .set({ endedAt: new Date() })
        .where(eq(attendanceSessions.id, id))
        .returning();
      return reply.send({ session: toPublicSession(updated[0]!) });
    },
  );

  // Students discover whether attendance is open right now.
  app.get(
    "/courses/:id/attendance/active",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;

      const session = (
        await app.db
          .select()
          .from(attendanceSessions)
          .where(and(eq(attendanceSessions.courseId, id), isNull(attendanceSessions.endedAt)))
          .limit(1)
      )[0];
      if (!session) return reply.send({ session: null, present: false });

      const record = (
        await app.db
          .select({ id: attendanceRecords.id })
          .from(attendanceRecords)
          .where(
            and(
              eq(attendanceRecords.sessionId, session.id),
              eq(attendanceRecords.studentId, request.user.sub),
            ),
          )
          .limit(1)
      )[0];
      return reply.send({ session: toPublicSession(session), present: record !== undefined });
    },
  );

  // Staff: live roster for one session.
  app.get(
    "/attendance/sessions/:id",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const session = (
        await app.db.select().from(attendanceSessions).where(eq(attendanceSessions.id, id)).limit(1)
      )[0];
      if (!session) return reply.code(404).send({ error: "Session not found" });

      const enrollment = await requireEnrolled(app.db, reply, session.courseId, request.user.sub);
      if (!enrollment) return;
      if (!canAuthor(enrollment)) {
        return reply.code(403).send({ error: "Only course staff can view the roster" });
      }

      const [records, students] = await Promise.all([
        app.db
          .select({
            studentId: attendanceRecords.studentId,
            studentName: users.fullName,
            checkedInAt: attendanceRecords.checkedInAt,
          })
          .from(attendanceRecords)
          .innerJoin(users, eq(attendanceRecords.studentId, users.id))
          .where(eq(attendanceRecords.sessionId, id))
          .orderBy(attendanceRecords.checkedInAt),
        app.db
          .select({ id: users.id, name: users.fullName })
          .from(enrollments)
          .innerJoin(users, eq(enrollments.userId, users.id))
          .where(
            and(
              eq(enrollments.courseId, session.courseId),
              eq(enrollments.courseRole, "student"),
            ),
          ),
      ]);

      const presentIds = new Set(records.map((r) => r.studentId));
      return reply.send({
        session: toPublicSession(session),
        present: records,
        absent: students.filter((s) => !presentIds.has(s.id)),
        enrolledCount: students.length,
      });
    },
  );

  // Attendance history: staff see per-student rates; students see their own.
  app.get(
    "/courses/:id/attendance",
    { onRequest: [app.authenticate] },
    async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const enrollment = await requireEnrolled(app.db, reply, id, request.user.sub);
      if (!enrollment) return;

      const sessions = await app.db
        .select()
        .from(attendanceSessions)
        .where(eq(attendanceSessions.courseId, id))
        .orderBy(desc(attendanceSessions.startedAt));
      const sessionIds = sessions.map((s) => s.id);
      const records =
        sessionIds.length > 0
          ? await app.db
              .select()
              .from(attendanceRecords)
              .where(inArray(attendanceRecords.sessionId, sessionIds))
          : [];

      if (canAuthor(enrollment)) {
        const students = await app.db
          .select({ id: users.id, name: users.fullName })
          .from(enrollments)
          .innerJoin(users, eq(enrollments.userId, users.id))
          .where(and(eq(enrollments.courseId, id), eq(enrollments.courseRole, "student")))
          .orderBy(users.fullName);
        const presentBy = new Map<string, number>();
        for (const record of records) {
          presentBy.set(record.studentId, (presentBy.get(record.studentId) ?? 0) + 1);
        }
        return reply.send({
          totalSessions: sessions.length,
          sessions: sessions.map(toPublicSession),
          students: students.map((s) => ({ ...s, present: presentBy.get(s.id) ?? 0 })),
        });
      }

      const mine = new Set(
        records.filter((r) => r.studentId === request.user.sub).map((r) => r.sessionId),
      );
      return reply.send({
        totalSessions: sessions.length,
        sessions: sessions.map((s) => ({ ...toPublicSession(s), present: mine.has(s.id) })),
      });
    },
  );
}
