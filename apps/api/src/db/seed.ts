/**
 * Seeds a demo pilot course so the app is explorable immediately after
 * `npm run db:push && npm run db:seed`.
 *
 * Demo accounts (password for all: EuiDemo2026!):
 *   dr.ahmed@eui.edu.eg   — professor, instructor of CSE241
 *   seif@eui.edu.eg       — student
 *   hares@eui.edu.eg      — student
 */
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { loadConfig } from "../config";
import { createDb } from "./client";
import {
  announcements,
  assignments,
  assignmentOutcomes,
  courseEvents,
  courses,
  enrollments,
  learningOutcomes,
  materials,
  users,
} from "./schema";

const config = loadConfig();
const { db, sql } = createDb(config.DATABASE_URL);

const PASSWORD = "EuiDemo2026!";

async function main() {
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, "dr.ahmed@eui.edu.eg"))
    .limit(1);
  if (existing.length > 0) {
    console.log("Seed data already present — nothing to do.");
    return;
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  const [professor, seif, hares] = await db
    .insert(users)
    .values([
      {
        email: "dr.ahmed@eui.edu.eg",
        fullName: "Dr. Ahmed Mostafa",
        role: "professor",
        passwordHash,
      },
      { email: "seif@eui.edu.eg", fullName: "Seif El Zeiny", passwordHash },
      { email: "hares@eui.edu.eg", fullName: "Mohamed Hares", passwordHash, locale: "ar" },
    ])
    .returning();

  const [course] = await db
    .insert(courses)
    .values({
      code: "CSE241",
      titleEn: "Database Systems",
      titleAr: "نظم قواعد البيانات",
      description:
        "Relational model, SQL, normalization, transactions, and indexing — with real datasets.",
      term: "Fall 2026",
      createdBy: professor!.id,
    })
    .returning();

  await db.insert(enrollments).values([
    { courseId: course!.id, userId: professor!.id, courseRole: "instructor" },
    { courseId: course!.id, userId: seif!.id, courseRole: "student" },
    { courseId: course!.id, userId: hares!.id, courseRole: "student" },
  ]);

  const [lo1, lo2] = await db
    .insert(learningOutcomes)
    .values([
      { courseId: course!.id, code: "LO1", description: "Design a normalized relational schema" },
      { courseId: course!.id, code: "LO2", description: "Write and optimize SQL queries" },
    ])
    .returning();

  await db.insert(announcements).values({
    courseId: course!.id,
    authorId: professor!.id,
    title: "Welcome to Database Systems",
    body: "Lectures are Sunday and Tuesday at 10:00 in Hall B. The first assignment is already posted — check the deadline in your calendar.",
  });

  await db.insert(materials).values({
    courseId: course!.id,
    title: "Lecture 1 — The Relational Model (slides)",
    kind: "link",
    url: "https://example.eui.edu.eg/cse241/lecture-1.pdf",
    createdBy: professor!.id,
  });

  const inWeeks = (w: number) => new Date(Date.now() + w * 7 * 24 * 60 * 60 * 1000);

  const [assignment] = await db
    .insert(assignments)
    .values({
      courseId: course!.id,
      title: "Assignment 1 — ER Modeling",
      description: "Model the university registration domain as an ER diagram, then map it to relations in 3NF.",
      dueAt: inWeeks(2),
      points: 100,
      createdBy: professor!.id,
    })
    .returning();

  await db.insert(assignmentOutcomes).values([
    { assignmentId: assignment!.id, outcomeId: lo1!.id },
    { assignmentId: assignment!.id, outcomeId: lo2!.id },
  ]);

  const lectureStart = (w: number, hour: number) => {
    const d = inWeeks(w);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  await db.insert(courseEvents).values([
    {
      courseId: course!.id,
      kind: "lecture",
      title: "Lecture — SQL Basics",
      location: "Hall B",
      startsAt: lectureStart(1, 10),
      endsAt: lectureStart(1, 12),
    },
    {
      courseId: course!.id,
      kind: "exam",
      title: "Midterm Exam",
      location: "Hall A",
      startsAt: lectureStart(6, 9),
      endsAt: lectureStart(6, 11),
    },
  ]);

  console.log("Seeded demo course CSE241 with 3 users. Password for all:", PASSWORD);
}

try {
  await main();
} finally {
  await sql.end();
}
