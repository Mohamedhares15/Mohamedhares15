/**
 * Early-warning signals (proposal §2.9, §5.6): "the early signals were all
 * there weeks before: submissions arriving later and later, logins thinning
 * out, quiz scores sliding." All of that data now lives in one database, so
 * the detector is transparent arithmetic — named rules with the evidence
 * attached, never a black box. It flags students for a HUMAN advisor; it
 * decides nothing (proposal §8: human-in-the-loop for anything that touches
 * a student's record).
 */

export interface StudentSignalsInput {
  studentId: string;
  studentName: string;
  /** Published assignments already past due, with this student's submission. */
  pastDueAssignments: { dueAt: Date; submittedAt: Date | null }[];
  /** Quiz score percentages, chronological by close time. */
  quizPcts: number[];
  attendance: { present: number; totalEnded: number };
  /** Weighted course total from the gradebook; null = nothing gradable yet. */
  totalPct: number | null;
}

export type SignalKind =
  | "missed_assignments"
  | "late_submissions"
  | "low_attendance"
  | "low_quiz_avg"
  | "quiz_decline"
  | "low_total";

export interface WarningSignal {
  kind: SignalKind;
  values: number[];
}

export interface StudentWarning {
  studentId: string;
  studentName: string;
  riskScore: number;
  level: "medium" | "high";
  signals: WarningSignal[];
}

const round = Math.round;

function evaluate(student: StudentSignalsInput): { score: number; signals: WarningSignal[] } {
  const signals: WarningSignal[] = [];
  let score = 0;

  const pastDue = student.pastDueAssignments;
  const missed = pastDue.filter((a) => a.submittedAt === null).length;
  if (pastDue.length >= 2 && missed / pastDue.length >= 1 / 3) {
    score += missed / pastDue.length >= 2 / 3 ? 3 : 2;
    signals.push({ kind: "missed_assignments", values: [missed, pastDue.length] });
  }

  const submitted = pastDue.filter((a) => a.submittedAt !== null);
  const late = submitted.filter((a) => a.submittedAt! > a.dueAt).length;
  if (submitted.length >= 2 && late / submitted.length >= 0.5) {
    score += 1;
    signals.push({ kind: "late_submissions", values: [late, submitted.length] });
  }

  const { present, totalEnded } = student.attendance;
  if (totalEnded >= 3) {
    const rate = present / totalEnded;
    if (rate < 0.4) {
      score += 3;
      signals.push({ kind: "low_attendance", values: [present, totalEnded] });
    } else if (rate < 0.6) {
      score += 2;
      signals.push({ kind: "low_attendance", values: [present, totalEnded] });
    }
  }

  if (student.quizPcts.length >= 2) {
    const avg = student.quizPcts.reduce((a, b) => a + b, 0) / student.quizPcts.length;
    if (avg < 50) {
      score += 2;
      signals.push({ kind: "low_quiz_avg", values: [round(avg)] });
    }
    const last = student.quizPcts[student.quizPcts.length - 1]!;
    const earlier = student.quizPcts.slice(0, -1);
    const earlierAvg = earlier.reduce((a, b) => a + b, 0) / earlier.length;
    if (last <= earlierAvg - 20) {
      score += 1;
      signals.push({ kind: "quiz_decline", values: [round(last), round(earlierAvg)] });
    }
  }

  if (student.totalPct !== null && student.totalPct < 50) {
    score += 2;
    signals.push({ kind: "low_total", values: [round(student.totalPct)] });
  }

  return { score, signals };
}

/** Only students worth an advisor's minute are returned, worst first. */
export function computeEarlyWarnings(students: StudentSignalsInput[]): StudentWarning[] {
  const warnings: StudentWarning[] = [];
  for (const student of students) {
    const { score, signals } = evaluate(student);
    if (score < 3) continue;
    warnings.push({
      studentId: student.studentId,
      studentName: student.studentName,
      riskScore: score,
      level: score >= 5 ? "high" : "medium",
      signals,
    });
  }
  return warnings.sort((a, b) => b.riskScore - a.riskScore);
}
