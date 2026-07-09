import type { GradebookItemGrade, GradebookRow } from "@eui/shared";

export interface GradebookStudent {
  id: string;
  name: string;
  email: string;
}

export interface GradebookItemDef {
  itemId: string;
  itemType: "assignment" | "quiz";
  title: string;
  points: number;
}

/** earned.get(studentId)?.get(itemId): number = graded, "pending" = awaiting
 *  grading, absent = not submitted/attempted. */
export interface GradebookInput {
  students: GradebookStudent[];
  items: GradebookItemDef[];
  earned: Map<string, Map<string, number | "pending">>;
  /** Assignments carry this % of the total; quizzes carry the remainder. */
  assignmentWeightPct: number;
}

function categoryPct(items: GradebookItemGrade[]): number | null {
  let earnedSum = 0;
  let possibleSum = 0;
  for (const item of items) {
    if (item.earned === "pending") continue; // not counted until a human grades it
    possibleSum += item.points;
    earnedSum += item.earned ?? 0; // unsubmitted counts as zero, visibly
  }
  if (possibleSum === 0) return null;
  return (earnedSum / possibleSum) * 100;
}

function round2(value: number | null): number | null {
  return value === null ? null : Math.round(value * 100) / 100;
}

/**
 * Pure gradebook math (proposal §4: weighting schemes, clear student-facing
 * view). Policy, stated plainly: unsubmitted work counts as zero; submitted
 * but ungraded work is excluded from both sides until a human grades it; the
 * total is the weighted mix of both categories, or whichever category exists.
 */
export function computeGradebook(input: GradebookInput): GradebookRow[] {
  const weight = input.assignmentWeightPct / 100;

  return input.students.map((student) => {
    const byItem = input.earned.get(student.id);
    const items: GradebookItemGrade[] = input.items.map((item) => ({
      itemId: item.itemId,
      itemType: item.itemType,
      title: item.title,
      points: item.points,
      earned: byItem?.get(item.itemId) ?? null,
    }));

    const assignmentPct = categoryPct(items.filter((i) => i.itemType === "assignment"));
    const quizPct = categoryPct(items.filter((i) => i.itemType === "quiz"));

    let totalPct: number | null;
    if (assignmentPct !== null && quizPct !== null) {
      totalPct = assignmentPct * weight + quizPct * (1 - weight);
    } else {
      totalPct = assignmentPct ?? quizPct;
    }

    return {
      studentId: student.id,
      studentName: student.name,
      studentEmail: student.email,
      items,
      assignmentPct: round2(assignmentPct),
      quizPct: round2(quizPct),
      totalPct: round2(totalPct),
    };
  });
}

export function gradebookToCsv(rows: GradebookRow[], items: GradebookItemDef[]): string {
  const escape = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const header = [
    "Student",
    "Email",
    ...items.map((i) => escape(`${i.title} (/${i.points})`)),
    "Assignments %",
    "Quizzes %",
    "Total %",
  ];
  const lines = rows.map((row) => {
    const cells = row.items.map((item) =>
      item.earned === "pending" ? "pending" : item.earned === null ? "" : String(item.earned),
    );
    return [
      escape(row.studentName),
      escape(row.studentEmail),
      ...cells,
      row.assignmentPct === null ? "" : String(row.assignmentPct),
      row.quizPct === null ? "" : String(row.quizPct),
      row.totalPct === null ? "" : String(row.totalPct),
    ].join(",");
  });
  return [header.join(","), ...lines].join("\n") + "\n";
}
