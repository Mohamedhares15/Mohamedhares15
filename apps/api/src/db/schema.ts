import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

// Parity-core data model (proposal Section 4) plus the learning-outcome
// tagging that makes Accreditation Autopilot (Section 5.3) possible later:
// outcomes are attached at assignment creation time, never backfilled.

export const userRole = pgEnum("user_role", [
  "student",
  "ta",
  "professor",
  "coordinator",
  "admin",
]);

export const courseRole = pgEnum("course_role", ["student", "ta", "instructor"]);
export const materialKind = pgEnum("material_kind", ["file", "link", "video"]);
export const eventKind = pgEnum("event_kind", ["lecture", "lab", "exam", "other"]);
export const questionKind = pgEnum("question_kind", [
  "mcq",
  "multi",
  "true_false",
  "short_answer",
]);
export const notificationKind = pgEnum("notification_kind", [
  "announcement",
  "assignment",
  "quiz",
  "grade",
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 320 }).notNull(),
    fullName: varchar("full_name", { length: 200 }).notNull(),
    role: userRole("role").notNull().default("student"),
    passwordHash: text("password_hash").notNull(),
    locale: varchar("locale", { length: 5 }).notNull().default("en"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email)],
);

export const courses = pgTable(
  "courses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 10 }).notNull(),
    titleEn: varchar("title_en", { length: 300 }).notNull(),
    titleAr: varchar("title_ar", { length: 300 }).notNull(),
    description: text("description").notNull().default(""),
    term: varchar("term", { length: 50 }).notNull(),
    // Gradebook weighting: assignments get this %, quizzes get the remainder.
    assignmentWeightPct: integer("assignment_weight_pct").notNull().default(50),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("courses_code_term_idx").on(t.code, t.term)],
);

export const enrollments = pgTable(
  "enrollments",
  {
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseRole: courseRole("course_role").notNull().default("student"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.userId] })],
);

export const materials = pgTable("materials", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 300 }).notNull(),
  kind: materialKind("kind").notNull(),
  // kind=link/video: url is set. kind=file: the storage columns are set and
  // clients download through the authenticated /materials/:id/download route.
  url: text("url"),
  storageKey: text("storage_key"),
  fileName: varchar("file_name", { length: 300 }),
  mimeType: varchar("mime_type", { length: 255 }),
  sizeBytes: integer("size_bytes"),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const announcements = pgTable("announcements", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  authorId: uuid("author_id")
    .notNull()
    .references(() => users.id),
  title: varchar("title", { length: 300 }).notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const assignments = pgTable("assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 300 }).notNull(),
  description: text("description").notNull().default(""),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  points: integer("points").notNull().default(100),
  published: boolean("published").notNull().default(true),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const submissions = pgTable(
  "submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    grade: numeric("grade", { precision: 7, scale: 2 }),
    feedback: text("feedback"),
    gradedBy: uuid("graded_by").references(() => users.id),
    gradedAt: timestamp("graded_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("submissions_assignment_student_idx").on(t.assignmentId, t.studentId)],
);

export const learningOutcomes = pgTable(
  "learning_outcomes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 20 }).notNull(),
    description: text("description").notNull().default(""),
  },
  (t) => [uniqueIndex("outcomes_course_code_idx").on(t.courseId, t.code)],
);

export const assignmentOutcomes = pgTable(
  "assignment_outcomes",
  {
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    outcomeId: uuid("outcome_id")
      .notNull()
      .references(() => learningOutcomes.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.assignmentId, t.outcomeId] })],
);

export const quizzes = pgTable("quizzes", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 300 }).notNull(),
  description: text("description").notNull().default(""),
  opensAt: timestamp("opens_at", { withTimezone: true }),
  closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),
  timeLimitMinutes: integer("time_limit_minutes"),
  // Exam Integrity Engine (proposal §5.2): serve each student this many
  // questions drawn from the bank; null = everyone gets the whole bank.
  questionsPerAttempt: integer("questions_per_attempt"),
  published: boolean("published").notNull().default(true),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const quizQuestions = pgTable("quiz_questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  quizId: uuid("quiz_id")
    .notNull()
    .references(() => quizzes.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  kind: questionKind("kind").notNull(),
  prompt: text("prompt").notNull(),
  // Kind-specific data: options / correctIndex / correctIndices /
  // correctAnswer / acceptedAnswers. The answer key never leaves the server.
  config: jsonb("config").notNull(),
  points: integer("points").notNull().default(1),
});

export const quizOutcomes = pgTable(
  "quiz_outcomes",
  {
    quizId: uuid("quiz_id")
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    outcomeId: uuid("outcome_id")
      .notNull()
      .references(() => learningOutcomes.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.quizId, t.outcomeId] })],
);

export const quizAttempts = pgTable(
  "quiz_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quizId: uuid("quiz_id")
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    // Per-student exam variation (§5.2): which questions this attempt was
    // served, in what order, with what option permutations.
    layout: jsonb("layout"),
    // { [questionId]: answer } in CANONICAL form (translated back through
    // the layout's option permutation before storing)
    answers: jsonb("answers"),
    score: numeric("score", { precision: 7, scale: 2 }),
    maxScore: numeric("max_score", { precision: 7, scale: 2 }),
  },
  (t) => [uniqueIndex("attempts_quiz_student_idx").on(t.quizId, t.studentId)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    kind: notificationKind("kind").notNull(),
    title: varchar("title", { length: 300 }).notNull(),
    body: text("body").notNull().default(""),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_created_idx").on(t.userId, t.createdAt)],
);

// Proof-of-Presence (proposal §5.1), server side. The rotating code expires
// faster than it can usefully be forwarded; the native companion app later
// replaces manual entry with BLE broadcast, peer witnessing, device
// attestation, and on-device biometric prompts — all verified against these
// same sessions. The secret never leaves the server.
export const attendanceSessions = pgTable("attendance_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  startedBy: uuid("started_by")
    .notNull()
    .references(() => users.id),
  secret: text("secret").notNull(),
  intervalSeconds: integer("interval_seconds").notNull().default(15),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
});

export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }).notNull().defaultNow(),
    method: varchar("method", { length: 20 }).notNull().default("code"),
  },
  (t) => [uniqueIndex("attendance_session_student_idx").on(t.sessionId, t.studentId)],
);

export const courseEvents = pgTable("course_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  kind: eventKind("kind").notNull(),
  title: varchar("title", { length: 300 }).notNull(),
  location: varchar("location", { length: 200 }),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }),
});
