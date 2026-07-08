import { and, eq } from "drizzle-orm";
import type { FastifyReply } from "fastify";
import type { Db } from "../db/client";
import { enrollments } from "../db/schema";

export type Enrollment = typeof enrollments.$inferSelect;

export async function getEnrollment(
  db: Db,
  courseId: string,
  userId: string,
): Promise<Enrollment | undefined> {
  const rows = await db
    .select()
    .from(enrollments)
    .where(and(eq(enrollments.courseId, courseId), eq(enrollments.userId, userId)))
    .limit(1);
  return rows[0];
}

/** Replies 403 and returns undefined when the user is not enrolled at all. */
export async function requireEnrolled(
  db: Db,
  reply: FastifyReply,
  courseId: string,
  userId: string,
): Promise<Enrollment | undefined> {
  const enrollment = await getEnrollment(db, courseId, userId);
  if (!enrollment) {
    await reply.code(403).send({ error: "You are not enrolled in this course" });
    return undefined;
  }
  return enrollment;
}

/** Instructors and TAs can author course content; students cannot. */
export function canAuthor(enrollment: Enrollment): boolean {
  return enrollment.courseRole === "instructor" || enrollment.courseRole === "ta";
}

/** Only the instructor grades; TAs draft but a human instructor decides. */
export function canGrade(enrollment: Enrollment): boolean {
  return enrollment.courseRole === "instructor";
}
