// Pure merge of a path's courses and accuracy steps into one ordered list,
// with the existing lock rule: an item is locked when it is not complete and
// the item before it is not complete (the first item is never locked).
export type PathCourseInput = {
  course_id: string;
  position: number;
  /** Assignment status; missing means not started. */
  status?: string | null;
};

export type PathStepInput = {
  id: string;
  after_course_position: number;
  seq: number;
  complete: boolean;
};

export type PathItem =
  | {
      type: "course";
      key: string;
      course_id: string;
      complete: boolean;
      locked: boolean;
    }
  | {
      type: "step";
      key: string;
      step_id: string;
      complete: boolean;
      locked: boolean;
    };

/**
 * Courses sort by position. A step sits after the course whose position equals
 * after_course_position (-1 = before the first course); steps at the same
 * place sort by seq. Ties between a course and a step go to the course.
 */
export function buildPathItems(
  courses: readonly PathCourseInput[],
  steps: readonly PathStepInput[]
): PathItem[] {
  type Entry = {
    sort: [number, number, number];
    item: { type: "course" | "step"; key: string; complete: boolean } & Record<string, string | boolean>;
  };
  const entries: Entry[] = [];
  for (const c of courses) {
    entries.push({
      sort: [c.position, 0, 0],
      item: {
        type: "course",
        key: `course:${c.course_id}`,
        course_id: c.course_id,
        complete: c.status === "completed",
      },
    });
  }
  for (const s of steps) {
    entries.push({
      sort: [s.after_course_position, 1, s.seq],
      item: {
        type: "step",
        key: `step:${s.id}`,
        step_id: s.id,
        complete: s.complete,
      },
    });
  }
  entries.sort(
    (a, b) => a.sort[0] - b.sort[0] || a.sort[1] - b.sort[1] || a.sort[2] - b.sort[2]
  );
  return entries.map((e, idx) => ({
    ...e.item,
    locked: idx > 0 && !e.item.complete && !entries[idx - 1].item.complete,
  })) as PathItem[];
}
