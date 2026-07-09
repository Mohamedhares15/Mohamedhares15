import { z } from "zod";

/**
 * Contracts shared between the API and every client (web now, the native
 * attendance companion app later). The API validates against these schemas;
 * clients import the inferred types so the two can never drift apart.
 */

export const ROLES = ["student", "ta", "professor", "coordinator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const COURSE_ROLES = ["student", "ta", "instructor"] as const;
export type CourseRole = (typeof COURSE_ROLES)[number];

export const MATERIAL_KINDS = ["file", "link", "video"] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];

export const EVENT_KINDS = ["lecture", "lab", "exam", "other"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  fullName: z.string().trim().min(2).max(200),
  password: z.string().min(10).max(200),
  locale: z.enum(LOCALES).default("en"),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export interface ApiUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  locale: Locale;
}

export interface AuthResponse {
  token: string;
  user: ApiUser;
}

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

export const createCourseSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,5}\s?\d{3}$/, "Course code like CSE 241"),
  titleEn: z.string().trim().min(2).max(300),
  titleAr: z.string().trim().min(2).max(300),
  description: z.string().trim().max(5000).default(""),
  term: z.string().trim().min(2).max(50),
});
export type CreateCourseInput = z.infer<typeof createCourseSchema>;

export const joinCourseSchema = z.object({
  code: z.string().trim().toUpperCase().min(4).max(10),
});
export type JoinCourseInput = z.infer<typeof joinCourseSchema>;

export interface CourseSummary {
  id: string;
  code: string;
  titleEn: string;
  titleAr: string;
  term: string;
  courseRole: CourseRole;
}

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(10000),
});
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

export const createMaterialSchema = z.object({
  title: z.string().trim().min(1).max(300),
  kind: z.enum(MATERIAL_KINDS),
  url: z.string().trim().url().max(2000),
});
export type CreateMaterialInput = z.infer<typeof createMaterialSchema>;

// ---------------------------------------------------------------------------
// Assignments, submissions, grading
// ---------------------------------------------------------------------------

export const createAssignmentSchema = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().max(10000).default(""),
  dueAt: z.coerce.date(),
  points: z.number().int().min(0).max(1000).default(100),
  /** Learning-outcome codes this assignment measures (accreditation groundwork). */
  outcomeCodes: z.array(z.string().trim().min(1).max(20)).default([]),
});
export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;

export const submitAssignmentSchema = z.object({
  content: z.string().trim().min(1).max(100000),
});
export type SubmitAssignmentInput = z.infer<typeof submitAssignmentSchema>;

export const gradeSubmissionSchema = z.object({
  grade: z.number().min(0),
  feedback: z.string().trim().max(10000).default(""),
});
export type GradeSubmissionInput = z.infer<typeof gradeSubmissionSchema>;

// ---------------------------------------------------------------------------
// Quizzes
// ---------------------------------------------------------------------------

export const QUESTION_KINDS = ["mcq", "multi", "true_false", "short_answer"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

const questionBase = {
  prompt: z.string().trim().min(1).max(5000),
  points: z.number().int().min(1).max(100).default(1),
};

export const quizQuestionInputSchema = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("mcq"),
      ...questionBase,
      options: z.array(z.string().trim().min(1).max(1000)).min(2).max(10),
      correctIndex: z.number().int().min(0),
    }),
    z.object({
      kind: z.literal("multi"),
      ...questionBase,
      options: z.array(z.string().trim().min(1).max(1000)).min(2).max(10),
      correctIndices: z.array(z.number().int().min(0)).min(1),
    }),
    z.object({
      kind: z.literal("true_false"),
      ...questionBase,
      correctAnswer: z.boolean(),
    }),
    z.object({
      kind: z.literal("short_answer"),
      ...questionBase,
      acceptedAnswers: z.array(z.string().trim().min(1).max(1000)).min(1).max(20),
    }),
  ])
  .superRefine((q, ctx) => {
    if (q.kind === "mcq" && q.correctIndex >= q.options.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "correctIndex out of range" });
    }
    if (q.kind === "multi" && q.correctIndices.some((i) => i >= q.options.length)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "correctIndices out of range" });
    }
  });
export type QuizQuestionInput = z.infer<typeof quizQuestionInputSchema>;

export const createQuizSchema = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().max(10000).default(""),
  opensAt: z.coerce.date().optional(),
  closesAt: z.coerce.date(),
  timeLimitMinutes: z.number().int().min(1).max(600).nullable().default(null),
  questions: z.array(quizQuestionInputSchema).min(1).max(200),
  /** Learning-outcome codes this quiz measures (accreditation groundwork). */
  outcomeCodes: z.array(z.string().trim().min(1).max(20)).default([]),
  /** Serve each student this many questions from the bank; null = all. */
  questionsPerAttempt: z.number().int().min(1).max(200).nullable().default(null),
});
export type CreateQuizInput = z.infer<typeof createQuizSchema>;

/** A student's answer: option index, option indices, boolean, or free text. */
export const quizAnswerSchema = z.union([
  z.number().int().min(0),
  z.array(z.number().int().min(0)),
  z.boolean(),
  z.string().max(5000),
]);
export type QuizAnswer = z.infer<typeof quizAnswerSchema>;

export const submitQuizSchema = z.object({
  answers: z.record(z.string().uuid(), quizAnswerSchema),
});
export type SubmitQuizInput = z.infer<typeof submitQuizSchema>;

/** What a student taking the quiz is allowed to see — never the answer key. */
export interface StudentQuestion {
  id: string;
  kind: QuestionKind;
  prompt: string;
  options: string[] | null;
  points: number;
  position: number;
}

// ---------------------------------------------------------------------------
// Gradebook
// ---------------------------------------------------------------------------

export const upsertOutcomesSchema = z.object({
  outcomes: z
    .array(
      z.object({
        code: z.string().trim().toUpperCase().min(1).max(20),
        description: z.string().trim().max(2000).default(""),
      }),
    )
    .min(1)
    .max(50),
});
export type UpsertOutcomesInput = z.infer<typeof upsertOutcomesSchema>;

export const updateCourseWeightsSchema = z.object({
  /** Percentage weight of assignments; quizzes get the remainder. */
  assignmentWeightPct: z.number().int().min(0).max(100),
});
export type UpdateCourseWeightsInput = z.infer<typeof updateCourseWeightsSchema>;

export interface GradebookItemGrade {
  itemId: string;
  itemType: "assignment" | "quiz";
  title: string;
  points: number;
  /** null = not submitted/attempted, "pending" = submitted awaiting grading */
  earned: number | null | "pending";
}

export interface GradebookRow {
  studentId: string;
  studentName: string;
  studentEmail: string;
  items: GradebookItemGrade[];
  /** Percentages per category; null when the category has no graded items. */
  assignmentPct: number | null;
  quizPct: number | null;
  /** Weighted total across the categories that exist. */
  totalPct: number | null;
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

export interface CalendarItem {
  id: string;
  courseId: string;
  courseCode: string;
  kind: EventKind | "deadline";
  title: string;
  startsAt: string;
  endsAt: string | null;
}
