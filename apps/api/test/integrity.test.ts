import { describe, expect, it } from "vitest";
import {
  analyzeSimilarity,
  buildLayout,
  displayOptions,
  mulberry32,
  toCanonicalAnswers,
  type IntegrityAttempt,
} from "../src/lib/integrity";
import type { quizQuestions } from "../src/db/schema";

type Row = typeof quizQuestions.$inferSelect;

let n = 0;
function q(kind: Row["kind"], config: object, points = 1): Row {
  n += 1;
  return {
    id: `q${n}`,
    quizId: "quiz",
    position: n,
    kind,
    prompt: `Q${n}`,
    config,
    points,
  };
}

const bank = [
  q("mcq", { options: ["a", "b", "c", "d"], correctIndex: 1 }),
  q("mcq", { options: ["x", "y", "z"], correctIndex: 0 }),
  q("true_false", { correctAnswer: true }),
  q("short_answer", { acceptedAnswers: ["btree"] }),
  q("mcq", { options: ["p", "q"], correctIndex: 0 }),
  q("multi", { options: ["1", "2", "3"], correctIndices: [0, 2] }),
];

describe("buildLayout", () => {
  it("is deterministic per seed and varies across seeds", () => {
    const layout1 = buildLayout(bank, null, mulberry32(42));
    const layout2 = buildLayout(bank, null, mulberry32(42));
    const layout3 = buildLayout(bank, null, mulberry32(1337));
    expect(layout1).toEqual(layout2);
    expect(layout1.questionIds).not.toEqual(layout3.questionIds);
    expect([...layout1.questionIds].sort()).toEqual(bank.map((x) => x.id).sort());
  });

  it("takes a subset when questionsPerAttempt is set", () => {
    const layout = buildLayout(bank, 3, mulberry32(7));
    expect(layout.questionIds).toHaveLength(3);
    expect(new Set(layout.questionIds).size).toBe(3);
  });

  it("permutes options and displayOptions applies the permutation", () => {
    const layout = buildLayout(bank, null, mulberry32(9));
    const mcq = bank[0]!;
    const perm = layout.optionOrder[mcq.id]!;
    expect([...perm].sort()).toEqual([0, 1, 2, 3]);
    const shown = displayOptions(layout, mcq)!;
    expect(shown).toHaveLength(4);
    expect(shown[0]).toBe(["a", "b", "c", "d"][perm[0]!]);
    // true/false questions get no permutation
    expect(layout.optionOrder[bank[2]!.id]).toBeUndefined();
  });
});

describe("toCanonicalAnswers", () => {
  it("maps display indices back to original indices", () => {
    const mcq = bank[0]!;
    const layout = {
      questionIds: [mcq.id, bank[2]!.id],
      optionOrder: { [mcq.id]: [2, 0, 3, 1] }, // display 0 shows original 2 ...
    };
    const canonical = toCanonicalAnswers(layout, bank, {
      [mcq.id]: 3, // display 3 → original 1 (the correct answer)
      [bank[2]!.id]: true,
    });
    expect(canonical[mcq.id]).toBe(1);
    expect(canonical[bank[2]!.id]).toBe(true);
  });

  it("sorts multi answers and drops unserved questions", () => {
    const multi = bank[5]!;
    const layout = { questionIds: [multi.id], optionOrder: { [multi.id]: [2, 1, 0] } };
    const canonical = toCanonicalAnswers(layout, bank, {
      [multi.id]: [2, 0], // display 2→orig 0, display 0→orig 2
      [bank[0]!.id]: 1, // not served — must be dropped
    });
    expect(canonical[multi.id]).toEqual([0, 2]);
    expect(canonical[bank[0]!.id]).toBeUndefined();
  });
});

describe("analyzeSimilarity", () => {
  function attempt(name: string, answers: Record<string, number>, correct: Record<string, boolean>): IntegrityAttempt {
    return {
      attemptId: name,
      studentId: name,
      studentName: name,
      answers,
      served: Object.keys(answers),
      correct,
    };
  }

  it("flags high similarity with shared wrong answers", () => {
    const answers = { q1: 3, q2: 2, q3: 1, q4: 0, q5: 1 };
    const wrong = { q1: false, q2: false, q3: false, q4: true, q5: true };
    const pairs = analyzeSimilarity([
      attempt("copycat-1", answers, wrong),
      attempt("copycat-2", answers, wrong),
      attempt("honest", { q1: 1, q2: 0, q3: 0, q4: 0, q5: 1 }, { q1: true, q2: true, q3: true, q4: true, q5: true }),
    ]);
    const flaggedPair = pairs[0]!;
    expect(flaggedPair.flagged).toBe(true);
    expect(flaggedPair.studentA).toBe("copycat-1");
    expect(flaggedPair.identicalWrongAnswers).toBe(3);
    expect(flaggedPair.similarityPct).toBe(100);
    // honest student is not flagged against anyone
    expect(pairs.filter((p) => p.flagged)).toHaveLength(1);
  });

  it("does not flag matching CORRECT answers (that is just studying)", () => {
    const answers = { q1: 1, q2: 0, q3: 1, q4: 0, q5: 0 };
    const allCorrect = { q1: true, q2: true, q3: true, q4: true, q5: true };
    const pairs = analyzeSimilarity([
      attempt("good-1", answers, allCorrect),
      attempt("good-2", answers, allCorrect),
    ]);
    expect(pairs[0]!.similarityPct).toBe(100);
    expect(pairs[0]!.flagged).toBe(false); // no identical wrong answers
  });

  it("needs enough common questions to flag", () => {
    const pairs = analyzeSimilarity([
      attempt("a", { q1: 2, q2: 2 }, { q1: false, q2: false }),
      attempt("b", { q1: 2, q2: 2 }, { q1: false, q2: false }),
    ]);
    expect(pairs[0]!.flagged).toBe(false); // only 2 common questions
  });
});
