import { describe, expect, it } from "vitest";
import { computeAccreditationReport } from "../src/lib/accreditation";
import type { GradebookItemDef } from "../src/lib/gradebook";
import type { GradebookRow } from "@eui/shared";

const course = { code: "CSE241", titleEn: "DB", titleAr: "قب", term: "Fall 2026" };

const items: GradebookItemDef[] = [
  { itemId: "a1", itemType: "assignment", title: "A1", points: 100 },
  { itemId: "q1", itemType: "quiz", title: "Q1", points: 10 },
];

function row(studentId: string, a1: number | null | "pending", q1: number | null | "pending", totalPct: number | null): GradebookRow {
  return {
    studentId,
    studentName: studentId,
    studentEmail: `${studentId}@eui.edu.eg`,
    items: [
      { itemId: "a1", itemType: "assignment", title: "A1", points: 100, earned: a1 },
      { itemId: "q1", itemType: "quiz", title: "Q1", points: 10, earned: q1 },
    ],
    assignmentPct: null,
    quizPct: null,
    totalPct,
  };
}

describe("computeAccreditationReport", () => {
  it("averages graded ratios per student and applies the threshold", () => {
    const report = computeAccreditationReport({
      course,
      outcomes: [{ id: "lo1", code: "LO1", description: "Design schemas" }],
      items,
      links: new Map([["lo1", ["a1", "q1"]]]),
      rows: [
        row("s1", 90, 9, 90), // avg(0.9, 0.9) = 90%
        row("s2", 30, 3, 30), // 30% — below threshold
        row("s3", "pending", null, null), // nothing graded — not assessed
      ],
    });
    const lo1 = report.outcomes[0]!;
    expect(lo1.attainmentPct).toBe(60); // mean of 90 and 30
    expect(lo1.studentsAssessed).toBe(2);
    expect(lo1.studentsAttained).toBe(1);
    expect(lo1.assessments).toHaveLength(2);
  });

  it("handles partially graded students and unlinked outcomes", () => {
    const report = computeAccreditationReport({
      course,
      outcomes: [
        { id: "lo1", code: "LO1", description: "" },
        { id: "lo2", code: "LO2", description: "" },
      ],
      items,
      links: new Map([["lo1", ["a1"]]]),
      rows: [row("s1", null, 8, 80)], // a1 unsubmitted → LO1 not assessed for s1
    });
    expect(report.outcomes[0]!.studentsAssessed).toBe(0);
    expect(report.outcomes[0]!.attainmentPct).toBeNull();
    expect(report.outcomes[1]!.assessments).toHaveLength(0);
    expect(report.outcomes[1]!.attainmentPct).toBeNull();
  });

  it("buckets the grade distribution over weighted totals", () => {
    const report = computeAccreditationReport({
      course,
      outcomes: [],
      items,
      links: new Map(),
      rows: [
        row("s1", 90, 9, 92),
        row("s2", 80, 8, 78),
        row("s3", 70, 7, 66),
        row("s4", 55, 5, 55),
        row("s5", 20, 2, 20),
        row("s6", "pending", "pending", null), // excluded
      ],
    });
    expect(report.gradeDistribution).toEqual({ A: 1, B: 1, C: 1, D: 1, F: 1 });
    expect(report.enrolledStudents).toBe(6);
    expect(report.attainmentThresholdPct).toBe(60);
  });
});
