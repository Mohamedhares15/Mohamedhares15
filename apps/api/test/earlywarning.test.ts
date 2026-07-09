import { describe, expect, it } from "vitest";
import { computeEarlyWarnings, type StudentSignalsInput } from "../src/lib/earlywarning";

const past = (days: number) => new Date(Date.now() - days * 86400_000);

function student(overrides: Partial<StudentSignalsInput>): StudentSignalsInput {
  return {
    studentId: "s1",
    studentName: "Student",
    pastDueAssignments: [],
    quizPcts: [],
    attendance: { present: 0, totalEnded: 0 },
    totalPct: null,
    ...overrides,
  };
}

describe("computeEarlyWarnings", () => {
  it("stays silent for a healthy student", () => {
    const warnings = computeEarlyWarnings([
      student({
        pastDueAssignments: [
          { dueAt: past(10), submittedAt: past(11) },
          { dueAt: past(5), submittedAt: past(6) },
        ],
        quizPcts: [80, 85],
        attendance: { present: 5, totalEnded: 5 },
        totalPct: 82,
      }),
    ]);
    expect(warnings).toHaveLength(0);
  });

  it("flags missed assignments plus low attendance as high risk", () => {
    const warnings = computeEarlyWarnings([
      student({
        pastDueAssignments: [
          { dueAt: past(10), submittedAt: null },
          { dueAt: past(5), submittedAt: null },
          { dueAt: past(2), submittedAt: past(1) },
        ],
        attendance: { present: 1, totalEnded: 4 },
      }),
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.level).toBe("high"); // 3 (2/3 missed) + 3 (25% attendance)
    const kinds = warnings[0]!.signals.map((s) => s.kind);
    expect(kinds).toContain("missed_assignments");
    expect(kinds).toContain("low_attendance");
    expect(
      warnings[0]!.signals.find((s) => s.kind === "missed_assignments")!.values,
    ).toEqual([2, 3]);
  });

  it("catches a sliding quiz trajectory with a failing total", () => {
    const warnings = computeEarlyWarnings([
      student({
        quizPcts: [75, 70, 40], // declining and pulling the average down
        totalPct: 45,
      }),
    ]);
    expect(warnings).toHaveLength(1);
    const kinds = warnings[0]!.signals.map((s) => s.kind);
    expect(kinds).toContain("quiz_decline");
    expect(kinds).toContain("low_total");
    expect(warnings[0]!.signals.find((s) => s.kind === "quiz_decline")!.values).toEqual([40, 73]);
  });

  it("counts chronic lateness, but lateness alone does not flag", () => {
    const lateOnly = computeEarlyWarnings([
      student({
        pastDueAssignments: [
          { dueAt: past(10), submittedAt: past(9) }, // late
          { dueAt: past(5), submittedAt: past(4) }, // late
        ],
      }),
    ]);
    expect(lateOnly).toHaveLength(0); // score 1 — below reporting threshold

    const lateAndFailing = computeEarlyWarnings([
      student({
        pastDueAssignments: [
          { dueAt: past(10), submittedAt: past(9) },
          { dueAt: past(5), submittedAt: past(4) },
        ],
        totalPct: 30,
      }),
    ]);
    expect(lateAndFailing).toHaveLength(1);
    expect(lateAndFailing[0]!.level).toBe("medium"); // 1 + 2
  });

  it("requires enough data before judging attendance or quizzes", () => {
    const warnings = computeEarlyWarnings([
      student({
        attendance: { present: 0, totalEnded: 2 }, // only 2 sessions — too few
        quizPcts: [10], // single quiz — no trend, no average rule
      }),
    ]);
    expect(warnings).toHaveLength(0);
  });

  it("sorts worst-first", () => {
    const warnings = computeEarlyWarnings([
      student({ studentId: "medium", studentName: "Medium", totalPct: 45, quizPcts: [40, 30] }),
      student({
        studentId: "high",
        studentName: "High",
        pastDueAssignments: [
          { dueAt: past(9), submittedAt: null },
          { dueAt: past(3), submittedAt: null },
        ],
        attendance: { present: 0, totalEnded: 4 },
        totalPct: 20,
      }),
    ]);
    expect(warnings.map((w) => w.studentId)).toEqual(["high", "medium"]);
  });
});
