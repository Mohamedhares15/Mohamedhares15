import type { QuizAnswer } from "@eui/shared";
import type { quizQuestions } from "../db/schema";
import type { QuestionConfig } from "./marking";

type QuestionRow = typeof quizQuestions.$inferSelect;

/**
 * Exam Integrity Engine (proposal §5.2): instead of filming students, remove
 * the value of copying. Every attempt gets its own layout — question subset,
 * question order, and option order — and afterwards answer-pattern analysis
 * flags improbable similarity for HUMAN review; nothing here accuses anyone
 * automatically.
 */

export interface AttemptLayout {
  /** Question ids served to this attempt, in display order. */
  questionIds: string[];
  /** questionId → displayPosition → original option index (mcq/multi only). */
  optionOrder: Record<string, number[]>;
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/** Deterministic PRNG for tests; production uses Math.random. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildLayout(
  questions: QuestionRow[],
  questionsPerAttempt: number | null,
  random: () => number = Math.random,
): AttemptLayout {
  const picked = shuffled(questions, random).slice(
    0,
    questionsPerAttempt && questionsPerAttempt > 0
      ? Math.min(questionsPerAttempt, questions.length)
      : questions.length,
  );

  const optionOrder: Record<string, number[]> = {};
  for (const question of picked) {
    const options = (question.config as QuestionConfig).options;
    if ((question.kind === "mcq" || question.kind === "multi") && options) {
      optionOrder[question.id] = shuffled(
        options.map((_, index) => index),
        random,
      );
    }
  }
  return { questionIds: picked.map((q) => q.id), optionOrder };
}

/** Identity layout for attempts created before per-student variation. */
export function identityLayout(questions: QuestionRow[]): AttemptLayout {
  return {
    questionIds: [...questions].sort((a, b) => a.position - b.position).map((q) => q.id),
    optionOrder: {},
  };
}

/** Reorder a question's options for display according to the layout. */
export function displayOptions(layout: AttemptLayout, question: QuestionRow): string[] | null {
  const options = (question.config as QuestionConfig).options;
  if (!options) return null;
  const perm = layout.optionOrder[question.id];
  if (!perm) return options;
  return perm.map((originalIndex) => options[originalIndex] ?? "");
}

/**
 * Translate display-indexed answers back to canonical (original) indices so
 * marking and similarity analysis always speak one language. Multi-select
 * answers are sorted so equality is order-insensitive.
 */
export function toCanonicalAnswers(
  layout: AttemptLayout,
  questions: QuestionRow[],
  answers: Record<string, QuizAnswer>,
): Record<string, QuizAnswer> {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const served = new Set(layout.questionIds);
  const canonical: Record<string, QuizAnswer> = {};

  for (const [questionId, answer] of Object.entries(answers)) {
    if (!served.has(questionId)) continue; // can't answer what you weren't asked
    const question = byId.get(questionId);
    if (!question) continue;
    const perm = layout.optionOrder[questionId];

    if (question.kind === "mcq" && typeof answer === "number") {
      canonical[questionId] = perm ? (perm[answer] ?? -1) : answer;
    } else if (question.kind === "multi" && Array.isArray(answer)) {
      const mapped = answer.map((index) => (perm ? (perm[index] ?? -1) : index));
      canonical[questionId] = [...new Set(mapped)].sort((a, b) => a - b);
    } else {
      canonical[questionId] = answer;
    }
  }
  return canonical;
}

// ---------------------------------------------------------------------------
// Post-hoc similarity analysis
// ---------------------------------------------------------------------------

export interface IntegrityAttempt {
  attemptId: string;
  studentId: string;
  studentName: string;
  answers: Record<string, QuizAnswer>;
  served: string[];
  /** questionId → was this answer correct (from marking). */
  correct: Record<string, boolean>;
}

export interface SimilarityPair {
  studentA: string;
  studentB: string;
  commonQuestions: number;
  identicalAnswers: number;
  identicalWrongAnswers: number;
  similarityPct: number;
  flagged: boolean;
}

const MIN_COMMON = 4;
const SIMILARITY_THRESHOLD = 0.85;
const MIN_IDENTICAL_WRONG = 2;

function sameAnswer(a: QuizAnswer, b: QuizAnswer): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => v === b[i]); // both canonical-sorted
  }
  if (typeof a === "string" && typeof b === "string") {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
  }
  return a === b;
}

/**
 * Pairwise comparison over commonly-served, answered questions. Identical
 * WRONG answers are the load-bearing signal — matching correct answers is
 * what studying looks like; matching mistakes is what copying looks like.
 */
export function analyzeSimilarity(attempts: IntegrityAttempt[]): SimilarityPair[] {
  const pairs: SimilarityPair[] = [];
  for (let i = 0; i < attempts.length; i++) {
    for (let j = i + 1; j < attempts.length; j++) {
      const a = attempts[i]!;
      const b = attempts[j]!;
      const common = a.served.filter(
        (questionId) =>
          b.served.includes(questionId) &&
          a.answers[questionId] !== undefined &&
          b.answers[questionId] !== undefined,
      );
      if (common.length === 0) continue;

      let identical = 0;
      let identicalWrong = 0;
      for (const questionId of common) {
        if (sameAnswer(a.answers[questionId]!, b.answers[questionId]!)) {
          identical += 1;
          if (!a.correct[questionId] && !b.correct[questionId]) identicalWrong += 1;
        }
      }

      const similarity = identical / common.length;
      pairs.push({
        studentA: a.studentName,
        studentB: b.studentName,
        commonQuestions: common.length,
        identicalAnswers: identical,
        identicalWrongAnswers: identicalWrong,
        similarityPct: Math.round(similarity * 1000) / 10,
        flagged:
          common.length >= MIN_COMMON &&
          similarity >= SIMILARITY_THRESHOLD &&
          identicalWrong >= MIN_IDENTICAL_WRONG,
      });
    }
  }
  return pairs.sort(
    (a, b) =>
      Number(b.flagged) - Number(a.flagged) ||
      b.identicalWrongAnswers - a.identicalWrongAnswers ||
      b.similarityPct - a.similarityPct,
  );
}
