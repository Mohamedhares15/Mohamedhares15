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
