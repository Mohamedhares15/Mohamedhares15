import type { GradebookRow } from "@eui/shared";
import type { GradebookItemDef } from "./gradebook";

/**
 * Accreditation Autopilot (proposal §5.3): because every assessment was
 * tagged to learning outcomes at creation time, the course report is a
 * computation, not an archaeology project.
 *
 * Attainment policy, stated plainly: an outcome's attainment is computed
 * over GRADED work only — a student counts as assessed for an outcome once
 * at least one linked assessment of theirs has a grade, their outcome score
 * is the average earned/points ratio across their graded linked assessments,
 * and they attain the outcome at >= the threshold (default 60%). Ungraded
 * and unsubmitted work is the gradebook's business, not the outcome report's.
 *
 * The exact NAQAAE template is aligned with the quality assurance unit in
 * Phase 2; this report carries the numbers that template needs.
 */

export interface OutcomeDef {
  id: string;
  code: string;
  description: string;
}

export interface AccreditationInput {
  course: { code: string; titleEn: string; titleAr: string; term: string };
  outcomes: OutcomeDef[];
  items: GradebookItemDef[];
  /** outcomeId → itemIds measuring it */
  links: Map<string, string[]>;
  rows: GradebookRow[];
  attainmentThresholdPct?: number;
}

export interface OutcomeReport {
  code: string;
  description: string;
  assessments: { title: string; itemType: "assignment" | "quiz"; points: number }[];
  /** Mean of per-student outcome scores over assessed students; null if none. */
  attainmentPct: number | null;
  studentsAssessed: number;
  studentsAttained: number;
}

export interface AccreditationReport {
  course: AccreditationInput["course"];
  generatedAt: string;
  enrolledStudents: number;
  totalAssessments: number;
  attainmentThresholdPct: number;
  outcomes: OutcomeReport[];
  /** Buckets over weighted course totals: A>=85, B>=75, C>=65, D>=50, F<50. */
  gradeDistribution: { A: number; B: number; C: number; D: number; F: number };
}

const round1 = (value: number) => Math.round(value * 10) / 10;

export function computeAccreditationReport(input: AccreditationInput): AccreditationReport {
  const threshold = input.attainmentThresholdPct ?? 60;
  const itemById = new Map(input.items.map((i) => [i.itemId, i]));

  const outcomes: OutcomeReport[] = input.outcomes.map((outcome) => {
    const linkedItems = (input.links.get(outcome.id) ?? [])
      .map((itemId) => itemById.get(itemId))
      .filter((item): item is GradebookItemDef => item !== undefined && item.points > 0);
    const linkedIds = new Set(linkedItems.map((i) => i.itemId));

    const studentScores: number[] = [];
    for (const row of input.rows) {
      const ratios = row.items
        .filter((item) => linkedIds.has(item.itemId) && typeof item.earned === "number")
        .map((item) => (item.earned as number) / (itemById.get(item.itemId)?.points ?? 1));
      if (ratios.length > 0) {
        studentScores.push((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100);
      }
    }

    return {
      code: outcome.code,
      description: outcome.description,
      assessments: linkedItems.map((i) => ({
        title: i.title,
        itemType: i.itemType,
        points: i.points,
      })),
      attainmentPct:
        studentScores.length > 0
          ? round1(studentScores.reduce((a, b) => a + b, 0) / studentScores.length)
          : null,
      studentsAssessed: studentScores.length,
      studentsAttained: studentScores.filter((s) => s >= threshold).length,
    };
  });

  const gradeDistribution = { A: 0, B: 0, C: 0, D: 0, F: 0 };
  for (const row of input.rows) {
    if (row.totalPct === null) continue;
    if (row.totalPct >= 85) gradeDistribution.A += 1;
    else if (row.totalPct >= 75) gradeDistribution.B += 1;
    else if (row.totalPct >= 65) gradeDistribution.C += 1;
    else if (row.totalPct >= 50) gradeDistribution.D += 1;
    else gradeDistribution.F += 1;
  }

  return {
    course: input.course,
    generatedAt: new Date().toISOString(),
    enrolledStudents: input.rows.length,
    totalAssessments: input.items.length,
    attainmentThresholdPct: threshold,
    outcomes,
    gradeDistribution,
  };
}
