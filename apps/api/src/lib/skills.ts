import type { GradebookRow } from "@eui/shared";
import type { GradebookItemDef } from "./gradebook";

/**
 * Skill Graph (proposal §5.7): "a transcript says a student got a B+ in a
 * database course. It does not say she can design a normalized schema."
 * This does. Every graded, outcome-tagged piece of work feeds a verified map
 * of demonstrated competencies — grades are not replaced, they are finally
 * explained. Same attainment math as the accreditation report, viewed from
 * the student's side, with the evidence attached.
 */

export interface SkillEvidence {
  title: string;
  itemType: "assignment" | "quiz";
  earned: number;
  points: number;
}

export interface StudentSkill {
  outcomeCode: string;
  outcomeDescription: string;
  /** Mean earned/points across this student's GRADED linked assessments. */
  attainmentPct: number | null;
  demonstrated: boolean;
  evidence: SkillEvidence[];
}

export interface CourseSkillsInput {
  outcomes: { id: string; code: string; description: string }[];
  items: GradebookItemDef[];
  /** outcomeId → itemIds measuring it */
  links: Map<string, string[]>;
  /** The student's gradebook row for this course. */
  row: GradebookRow | undefined;
}

export const DEMONSTRATED_THRESHOLD_PCT = 60;

export function computeStudentSkills(input: CourseSkillsInput): StudentSkill[] {
  if (!input.row) return [];
  const itemById = new Map(input.items.map((i) => [i.itemId, i]));
  const earnedByItem = new Map(input.row.items.map((i) => [i.itemId, i.earned]));

  const skills: StudentSkill[] = [];
  for (const outcome of input.outcomes) {
    const linkedIds = input.links.get(outcome.id) ?? [];
    const evidence: SkillEvidence[] = [];
    for (const itemId of linkedIds) {
      const item = itemById.get(itemId);
      const earned = earnedByItem.get(itemId);
      if (!item || item.points <= 0) continue;
      if (typeof earned !== "number") continue; // ungraded/unsubmitted is not evidence
      evidence.push({
        title: item.title,
        itemType: item.itemType,
        earned,
        points: item.points,
      });
    }
    if (linkedIds.length === 0) continue; // outcome not assessed by anything yet

    const attainmentPct =
      evidence.length > 0
        ? Math.round(
            (evidence.reduce((sum, e) => sum + e.earned / e.points, 0) / evidence.length) * 1000,
          ) / 10
        : null;

    skills.push({
      outcomeCode: outcome.code,
      outcomeDescription: outcome.description,
      attainmentPct,
      demonstrated: attainmentPct !== null && attainmentPct >= DEMONSTRATED_THRESHOLD_PCT,
      evidence,
    });
  }
  return skills.sort((a, b) => a.outcomeCode.localeCompare(b.outcomeCode));
}
