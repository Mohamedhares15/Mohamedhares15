import { describe, expect, it } from "vitest";
import { detectCollisions, type LoadItem } from "../src/lib/airtraffic";

const T0 = Date.parse("2026-10-01T10:00:00Z");
const hours = (h: number) => new Date(T0 + h * 3600_000);

function item(id: string, courseId: string, at: Date, kind: LoadItem["kind"] = "assignment"): LoadItem {
  return { id, courseId, courseCode: courseId.toUpperCase(), title: id, kind, at };
}

const pairs = [
  { studentId: "s1", courseId: "a" },
  { studentId: "s1", courseId: "b" },
  { studentId: "s2", courseId: "a" },
  { studentId: "s3", courseId: "b" },
];

describe("detectCollisions", () => {
  it("flags two courses' deadlines inside the window, counts shared students", () => {
    const collisions = detectCollisions({
      items: [item("i1", "a", hours(0)), item("i2", "b", hours(20))],
      enrollmentPairs: pairs,
    });
    expect(collisions).toHaveLength(1);
    expect(collisions[0]!.courseCodes.sort()).toEqual(["A", "B"]);
    expect(collisions[0]!.sharedStudents).toBe(1); // only s1 is in both
    expect(collisions[0]!.severity).toBe("warning");
  });

  it("does not flag deadlines beyond the window or in one course only", () => {
    expect(
      detectCollisions({
        items: [item("i1", "a", hours(0)), item("i2", "b", hours(72))],
        enrollmentPairs: pairs,
      }),
    ).toHaveLength(0);
    expect(
      detectCollisions({
        items: [item("i1", "a", hours(0)), item("i2", "a", hours(2))],
        enrollmentPairs: pairs,
      }),
    ).toHaveLength(0);
  });

  it("suppresses clusters with no shared students", () => {
    const collisions = detectCollisions({
      items: [item("i1", "a", hours(0)), item("i2", "c", hours(4))],
      enrollmentPairs: pairs, // nobody takes both a and c
    });
    expect(collisions).toHaveLength(0);
  });

  it("marks three items in the window as high severity", () => {
    const collisions = detectCollisions({
      items: [
        item("i1", "a", hours(0)),
        item("i2", "b", hours(10), "quiz"),
        item("i3", "a", hours(20), "exam"),
      ],
      enrollmentPairs: pairs,
    });
    expect(collisions).toHaveLength(1);
    expect(collisions[0]!.items).toHaveLength(3);
    expect(collisions[0]!.severity).toBe("high");
  });

  it("respects requireCourseIds scoping", () => {
    const items = [item("i1", "a", hours(0)), item("i2", "b", hours(5))];
    expect(
      detectCollisions({ items, enrollmentPairs: pairs, requireCourseIds: new Set(["c"]) }),
    ).toHaveLength(0);
    expect(
      detectCollisions({ items, enrollmentPairs: pairs, requireCourseIds: new Set(["a"]) }),
    ).toHaveLength(1);
  });

  it("splits clusters at quiet gaps", () => {
    const collisions = detectCollisions({
      items: [
        item("i1", "a", hours(0)),
        item("i2", "b", hours(10)),
        item("i3", "a", hours(100)),
        item("i4", "b", hours(110)),
      ],
      enrollmentPairs: pairs,
    });
    expect(collisions).toHaveLength(2);
  });
});
