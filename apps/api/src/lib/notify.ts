import { and, eq, ne } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import type { Db } from "../db/client";
import { enrollments, notifications, users, type notificationKind } from "../db/schema";
import type { Mailer } from "./mailer";

type NotificationKind = (typeof notificationKind.enumValues)[number];

export interface NotifyDeps {
  db: Db;
  mailer: Mailer;
  log: FastifyBaseLogger;
}

interface NotificationContent {
  kind: NotificationKind;
  title: string;
  body: string;
}

function excerpt(text: string, max = 200): string {
  const clean = text.trim();
  return clean.length <= max ? clean : clean.slice(0, max - 1) + "…";
}

async function persistAndMail(
  deps: NotifyDeps,
  courseId: string,
  recipients: { id: string; email: string }[],
  content: NotificationContent,
) {
  if (recipients.length === 0) return;

  await deps.db.insert(notifications).values(
    recipients.map((r) => ({
      userId: r.id,
      courseId,
      kind: content.kind,
      title: excerpt(content.title, 300),
      body: excerpt(content.body),
    })),
  );

  // Best-effort email mirror — never blocks or fails the request.
  void Promise.allSettled(
    recipients.map((r) => deps.mailer.send(r.email, content.title, content.body)),
  ).then((results) => {
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed > 0) deps.log.warn({ failed }, "some notification emails failed to send");
  });
}

/** Everyone enrolled in the course except the actor (authors don't need to
 *  hear about their own post). */
export async function notifyCourse(
  deps: NotifyDeps,
  courseId: string,
  actorId: string,
  content: NotificationContent,
) {
  const recipients = await deps.db
    .select({ id: users.id, email: users.email })
    .from(enrollments)
    .innerJoin(users, eq(enrollments.userId, users.id))
    .where(and(eq(enrollments.courseId, courseId), ne(enrollments.userId, actorId)));
  await persistAndMail(deps, courseId, recipients, content);
}

export async function notifyUser(
  deps: NotifyDeps,
  courseId: string,
  userId: string,
  content: NotificationContent,
) {
  const recipient = (
    await deps.db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
  )[0];
  if (!recipient) return;
  await persistAndMail(deps, courseId, [recipient], content);
}
