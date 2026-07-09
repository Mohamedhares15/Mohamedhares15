import { describe, expect, it } from "vitest";
import { markQuiz } from "../src/lib/marking";
import type { quizQuestions } from "../src/db/schema";

type Row = typeof quizQuestions.$inferSelect;

let n = 0;
function q(kind: Row["kind"], config: object, points = 1): Row {
  n += 1;
  return {
    id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`,
    quizId: "00000000-0000-0000-0000-000000000000",
    position: n,
    kind,
    prompt: `Q${n}`,
    config,
    points,
  };
}

describe("markQuiz", () => {
  it("marks mcq by exact index", () => {
    const question = q("mcq", { options: ["a", "b", "c"], correctIndex: 1 }, 2);
    expect(markQuiz([question], { [question.id]: 1 }).score).toBe(2);
    expect(markQuiz([question], { [question.id]: 0 }).score).toBe(0);
    expect(markQuiz([question], { [question.id]: "1" }).score).toBe(0); // wrong type
  });

  it("marks multi by set equality, order- and duplicate-insensitive", () => {
    const question = q("multi", { options: ["a", "b", "c", "d"], correctIndices: [0, 2] }, 3);
    expect(markQuiz([question], { [question.id]: [2, 0] }).score).toBe(3);
    expect(markQuiz([question], { [question.id]: [0, 2, 2] }).score).toBe(3);
    expect(markQuiz([question], { [question.id]: [0] }).score).toBe(0);
    expect(markQuiz([question], { [question.id]: [0, 2, 3] }).score).toBe(0);
  });

  it("marks true/false strictly by boolean", () => {
    const question = q("true_false", { correctAnswer: false });
    expect(markQuiz([question], { [question.id]: false }).score).toBe(1);
    expect(markQuiz([question], { [question.id]: true }).score).toBe(0);
    expect(markQuiz([question], { [question.id]: "false" }).score).toBe(0);
  });

  it("marks short answers case/whitespace-insensitively against any accepted answer", () => {
    const question = q("short_answer", { acceptedAnswers: ["B-Tree", "btree index"] });
    expect(markQuiz([question], { [question.id]: "  b-tree " }).score).toBe(1);
    expect(markQuiz([question], { [question.id]: "BTREE   INDEX" }).score).toBe(1);
    expect(markQuiz([question], { [question.id]: "hash index" }).score).toBe(0);
  });

  it("treats missing answers as wrong, never throws", () => {
    const questions = [
      q("mcq", { options: ["a", "b"], correctIndex: 0 }, 2),
      q("true_false", { correctAnswer: true }, 3),
    ];
    const result = markQuiz(questions, {});
    expect(result.score).toBe(0);
    expect(result.maxScore).toBe(5);
    expect(result.perQuestion).toHaveLength(2);
  });

  it("sums points across mixed questions", () => {
    const q1 = q("mcq", { options: ["a", "b"], correctIndex: 0 }, 2);
    const q2 = q("short_answer", { acceptedAnswers: ["x"] }, 5);
    const result = markQuiz([q1, q2], { [q1.id]: 0, [q2.id]: "x" });
    expect(result.score).toBe(7);
    expect(result.maxScore).toBe(7);
  });
});
