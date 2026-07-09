import type { QuizAnswer } from "@eui/shared";
import type { quizQuestions } from "../db/schema";

type QuestionRow = typeof quizQuestions.$inferSelect;

export interface QuestionConfig {
  options?: string[];
  correctIndex?: number;
  correctIndices?: number[];
  correctAnswer?: boolean;
  acceptedAnswers?: string[];
}

export interface MarkedQuestion {
  questionId: string;
  correct: boolean;
  awarded: number;
  points: number;
}

export interface MarkResult {
  score: number;
  maxScore: number;
  perQuestion: MarkedQuestion[];
}

function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Deterministic auto-marking (proposal §4 "automatic marking where
 * appropriate"). Pure function: no I/O, so it is exhaustively unit-testable.
 * Unanswered or malformed answers mark as wrong rather than throwing — a
 * student's stray input must never crash grading. No partial credit in v1.
 */
export function markQuiz(
  questions: QuestionRow[],
  answers: Record<string, QuizAnswer>,
): MarkResult {
  const perQuestion: MarkedQuestion[] = questions.map((q) => {
    const config = q.config as QuestionConfig;
    const answer = answers[q.id];
    let correct = false;

    switch (q.kind) {
      case "mcq":
        correct = typeof answer === "number" && answer === config.correctIndex;
        break;
      case "multi": {
        const expected = [...(config.correctIndices ?? [])].sort((a, b) => a - b);
        const given = Array.isArray(answer)
          ? [...new Set(answer)].sort((a, b) => a - b)
          : null;
        correct =
          given !== null &&
          given.length === expected.length &&
          given.every((v, i) => v === expected[i]);
        break;
      }
      case "true_false":
        correct = typeof answer === "boolean" && answer === config.correctAnswer;
        break;
      case "short_answer":
        correct =
          typeof answer === "string" &&
          (config.acceptedAnswers ?? []).some((a) => normalize(a) === normalize(answer));
        break;
    }

    return { questionId: q.id, correct, awarded: correct ? q.points : 0, points: q.points };
  });

  return {
    score: perQuestion.reduce((sum, q) => sum + q.awarded, 0),
    maxScore: perQuestion.reduce((sum, q) => sum + q.points, 0),
    perQuestion,
  };
}
