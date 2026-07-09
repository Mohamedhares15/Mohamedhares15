import { describe, expect, it } from "vitest";
import { computeStudentSkills } from "../src/lib/skills";
import type { GradebookItemDef } from "../src/lib/gradebook";
import type { GradebookRow } from "@eui/shared";

const items: GradebookItemDef[] = [
  { itemId: "a1", itemType: "assignment", title: "A1", points: 100 },
  { itemId: "q1", itemType: "quiz", title: "Q1", points: 10 },
  { itemId: "a2", itemType: "assignment", title: "A2", points: 50 },
];

function row(earned: Record<string, number | null | "pending">): GradebookRow {
  return {
    studentId: "s1",
    studentName: "S",
    studentEmail: "s@eui.edu.eg",
    items: items.map((i) => ({ ...i, earned: earned[i.itemId] ?? null })),
    assignmentPct: null,
    quizPct: null,
    totalPct: null,
  };
}

const outcomes = [
  { id: "lo1", code: "LO1", description: "Design schemas" },
  { id: "lo2", code: "LO2", description: "Optimize queries" },
  { id: "lo3", code: "LO3", description: "Untaught thing" },
];

describe("computeStudentSkills", () => {
  it("computes attainment from graded evidence and marks demonstrated at 60%", () => {
    const skills = computeStudentSkills({
      outcomes,
      items,
      links: new Map([
        ["lo1", ["a1", "q1"]],
        ["lo2", ["a2"]],
      ]),
      row: row({ a1: 90, q1: 9, a2: 20 }),
    });
    expect(skills).toHaveLength(2); // lo3 has no assessments — not listed
    const lo1 = skills.find((s) => s.outcomeCode === "LO1")!;
    expect(lo1.attainmentPct).toBe(90);
    expect(lo1.demonstrated).toBe(true);
    expect(lo1.evidence).toHaveLength(2);
    const lo2 = skills.find((s) => s.outcomeCode === "LO2")!;
    expect(lo2.attainmentPct).toBe(40);
    expect(lo2.demonstrated).toBe(false);
  });

  it("keeps ungraded and unsubmitted work out of the evidence", () => {
    const skills = computeStudentSkills({
      outcomes: [outcomes[0]!],
      items,
      links: new Map([["lo1", ["a1", "q1"]]]),
      row: row({ a1: "pending", q1: null }),
    });
    expect(skills).toHaveLength(1);
    expect(skills[0]!.attainmentPct).toBeNull();
    expect(skills[0]!.demonstrated).toBe(false);
    expect(skills[0]!.evidence).toHaveLength(0);
  });

  it("returns nothing without a gradebook row", () => {
    expect(
      computeStudentSkills({ outcomes, items, links: new Map(), row: undefined }),
    ).toHaveLength(0);
  });
});
