import { describe, expect, it } from "vitest";
import { computeGradebook, gradebookToCsv, type GradebookItemDef } from "../src/lib/gradebook";

const students = [
  { id: "s1", name: "Seif", email: "seif@eui.edu.eg" },
  { id: "s2", name: "Hares", email: "hares@eui.edu.eg" },
];

const items: GradebookItemDef[] = [
  { itemId: "a1", itemType: "assignment", title: "A1", points: 100 },
  { itemId: "a2", itemType: "assignment", title: "A2", points: 50 },
  { itemId: "q1", itemType: "quiz", title: "Q1", points: 10 },
];

describe("computeGradebook", () => {
  it("weights categories per the course setting", () => {
    const earned = new Map([
      ["s1", new Map<string, number | "pending">([["a1", 80], ["a2", 40], ["q1", 9]])],
    ]);
    const [row] = computeGradebook({ students: [students[0]!], items, earned, assignmentWeightPct: 60 });
    expect(row!.assignmentPct).toBe(80); // 120/150
    expect(row!.quizPct).toBe(90); // 9/10
    expect(row!.totalPct).toBe(84); // 80*0.6 + 90*0.4
  });

  it("counts unsubmitted as zero and excludes pending from both sides", () => {
    const earned = new Map([
      // a1 graded 100, a2 pending, q1 never attempted
      ["s1", new Map<string, number | "pending">([["a1", 100], ["a2", "pending"]])],
    ]);
    const [row] = computeGradebook({ students: [students[0]!], items, earned, assignmentWeightPct: 50 });
    expect(row!.assignmentPct).toBe(100); // pending a2 excluded entirely
    expect(row!.quizPct).toBe(0); // unattempted quiz counts as zero
    expect(row!.totalPct).toBe(50);
  });

  it("falls back to the existing category when the other has no items", () => {
    const onlyAssignments = items.filter((i) => i.itemType === "assignment");
    const earned = new Map([["s1", new Map<string, number | "pending">([["a1", 75], ["a2", 50]])]]);
    const [row] = computeGradebook({
      students: [students[0]!],
      items: onlyAssignments,
      earned,
      assignmentWeightPct: 30,
    });
    expect(row!.quizPct).toBeNull();
    expect(row!.totalPct).toBe(row!.assignmentPct);
  });

  it("returns nulls for a course with no gradable items", () => {
    const [row] = computeGradebook({
      students: [students[0]!],
      items: [],
      earned: new Map(),
      assignmentWeightPct: 50,
    });
    expect(row!.totalPct).toBeNull();
  });

  it("produces a row for every student, even with no data", () => {
    const rows = computeGradebook({ students, items, earned: new Map(), assignmentWeightPct: 50 });
    expect(rows).toHaveLength(2);
    expect(rows[1]!.totalPct).toBe(0);
  });
});

describe("gradebookToCsv", () => {
  it("escapes commas and quotes, renders pending and missing cells", () => {
    const earned = new Map([
      ["s1", new Map<string, number | "pending">([["a1", 80], ["a2", "pending"]])],
    ]);
    const csvItems: GradebookItemDef[] = [
      { itemId: "a1", itemType: "assignment", title: 'Essay, "final"', points: 100 },
      { itemId: "a2", itemType: "assignment", title: "A2", points: 50 },
    ];
    const rows = computeGradebook({
      students: [students[0]!],
      items: csvItems,
      earned,
      assignmentWeightPct: 50,
    });
    const csv = gradebookToCsv(rows, csvItems);
    expect(csv).toContain('"Essay, ""final"" (/100)"');
    const dataLine = csv.trim().split("\n")[1]!;
    expect(dataLine).toBe("Seif,seif@eui.edu.eg,80,pending,80,,80");
  });
});
