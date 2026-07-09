import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import {
  assignmentOutcomes,
  courses,
  enrollments,
  learningOutcomes,
  quizOutcomes,
} from "../db/schema";
import { computeStudentSkills, type StudentSkill } from "../lib/skills";
import { buildGradebook } from "./gradebook";

export interface CourseSkills {
  courseId: string;
  courseCode: string;
  titleEn: string;
  titleAr: string;
  term: string;
  skills: StudentSkill[];
}

export async function skillRoutes(app: FastifyInstance) {
  // The student's own verified skill graph across every course they take.
  app.get("/me/skills", { onRequest: [app.authenticate] }, async (request) => {
    const myCourses = await app.db
      .select({ course: courses })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(
        and(eq(enrollments.userId, request.user.sub), eq(enrollments.courseRole, "student")),
      );

    const [assignmentLinks, quizLinks] = await Promise.all([
      app.db.select().from(assignmentOutcomes),
      app.db.select().from(quizOutcomes),
    ]);

    const result: CourseSkills[] = [];
    for (const { course } of myCourses) {
      const outcomes = await app.db
        .select()
        .from(learningOutcomes)
        .where(eq(learningOutcomes.courseId, course.id))
        .orderBy(learningOutcomes.code);
      if (outcomes.length === 0) continue;

      const outcomeIds = new Set(outcomes.map((o) => o.id));
      const links = new Map<string, string[]>();
      const link = (outcomeId: string, itemId: string) => {
        if (!outcomeIds.has(outcomeId)) return;
        links.set(outcomeId, [...(links.get(outcomeId) ?? []), itemId]);
      };
      for (const l of assignmentLinks) link(l.outcomeId, l.assignmentId);
      for (const l of quizLinks) link(l.outcomeId, l.quizId);

      const gradebook = await buildGradebook(app.db, course.id, course.assignmentWeightPct);
      const skills = computeStudentSkills({
        outcomes,
        items: gradebook.items,
        links,
        row: gradebook.rows.find((r) => r.studentId === request.user.sub),
      });
      if (skills.length === 0) continue;

      result.push({
        courseId: course.id,
        courseCode: course.code,
        titleEn: course.titleEn,
        titleAr: course.titleAr,
        term: course.term,
        skills,
      });
    }

    return { courses: result };
  });
}
