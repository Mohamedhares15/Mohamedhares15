/**
 * Academic Air-Traffic Control (proposal §5.4): because the platform sees
 * every course at once, it can do what no individual professor can — detect
 * deadline collisions before they happen. Pure functions over the same data
 * the unified calendar already aggregates.
 */

export interface LoadItem {
  id: string;
  courseId: string;
  courseCode: string;
  title: string;
  kind: "assignment" | "quiz" | "exam";
  at: Date;
}

export interface Collision {
  windowStart: string;
  windowEnd: string;
  items: (Omit<LoadItem, "at"> & { at: string })[];
  courseCodes: string[];
  /** Students enrolled in at least two of the cluster's courses. */
  sharedStudents: number;
  severity: "warning" | "high";
}

export interface DetectOptions {
  items: LoadItem[];
  /** Student enrollments across the relevant courses. */
  enrollmentPairs: { studentId: string; courseId: string }[];
  windowHours?: number;
  /** Only report clusters touching at least one of these courses. */
  requireCourseIds?: Set<string>;
  minSharedStudents?: number;
}

export function detectCollisions(options: DetectOptions): Collision[] {
  const windowMs = (options.windowHours ?? 48) * 3600_000;
  const minShared = options.minSharedStudents ?? 1;

  const coursesByStudent = new Map<string, Set<string>>();
  for (const pair of options.enrollmentPairs) {
    let set = coursesByStudent.get(pair.studentId);
    if (!set) {
      set = new Set();
      coursesByStudent.set(pair.studentId, set);
    }
    set.add(pair.courseId);
  }

  // Cluster: sorted by time; an item joins the cluster while it is within
  // the window of the cluster's FIRST item, so a cluster spans at most one
  // window and a quiet gap always starts a new one.
  const sorted = [...options.items].sort((a, b) => a.at.getTime() - b.at.getTime());
  const clusters: LoadItem[][] = [];
  for (const item of sorted) {
    const current = clusters[clusters.length - 1];
    if (current && item.at.getTime() - current[0]!.at.getTime() <= windowMs) {
      current.push(item);
    } else {
      clusters.push([item]);
    }
  }

  const collisions: Collision[] = [];
  for (const cluster of clusters) {
    if (cluster.length < 2) continue;
    const clusterCourses = new Set(cluster.map((i) => i.courseId));
    if (clusterCourses.size < 2) continue;
    if (
      options.requireCourseIds &&
      ![...clusterCourses].some((id) => options.requireCourseIds!.has(id))
    ) {
      continue;
    }

    let sharedStudents = 0;
    for (const courses of coursesByStudent.values()) {
      let hit = 0;
      for (const courseId of clusterCourses) if (courses.has(courseId)) hit += 1;
      if (hit >= 2) sharedStudents += 1;
    }
    if (sharedStudents < minShared) continue;

    collisions.push({
      windowStart: cluster[0]!.at.toISOString(),
      windowEnd: cluster[cluster.length - 1]!.at.toISOString(),
      items: cluster.map((i) => ({ ...i, at: i.at.toISOString() })),
      courseCodes: [...new Set(cluster.map((i) => i.courseCode))],
      sharedStudents,
      severity: cluster.length >= 3 || sharedStudents >= 30 ? "high" : "warning",
    });
  }
  return collisions;
}
