// Pure aggregation for the learning path report. No I/O: the loader fetches rows and passes
// them in. Read-only reporting; completion and score rules are the ones the learner sees.
import { evaluateLearnerPath } from "../accuracy/learner-paths";
import { readTimeSpent } from "../time-tracking";

export type PathReportInput = {
  path: {
    id: string;
    title: string;
    courses: {
      course_id: string;
      title: string;
      position: number;
      lessonIds: string[];
      quizzes: { lesson_id: string; title: string }[];
    }[];
    steps: {
      id: string;
      title: string;
      kind: string;
      after_course_position: number;
      seq: number;
      pass_mark: number | null;
    }[];
  };
  learners: { id: string; name: string; email: string }[];
  assignments: {
    course_id: string;
    user_id: string;
    status: string;
    completed_at: string | null;
    progress?: unknown;
  }[];
  quizAttempts: { lesson_id: string; user_id: string; percentage: number | null; passed: boolean | null }[];
  results: {
    id: string;
    step_id: string;
    user_id: string;
    created_at: string;
    /** 0..1 fraction as stored. */
    accuracy: number;
    deleted_at?: string | null;
  }[];
  stepProgress: {
    step_id: string;
    user_id: string;
    signed_off_at: string | null;
    cleared_at: string | null;
  }[];
};

export type ReportColumn = { key: string; kind: "course" | "quiz" | "step"; title: string };

export type ReportCell =
  | { kind: "course"; status: "not_started" | "in_progress" | "completed"; completedAt: string | null; lessonsDone: number; lessonsTotal: number }
  | { kind: "quiz"; status: "not_attempted" | "passed" | "failed"; bestPct: number | null; attempts: number }
  | { kind: "step"; status: "not_started" | "scored" | "signed_off"; bestPct: number | null; attempts: number };

export type LearnerReport = {
  id: string;
  name: string;
  email: string;
  completionPct: number;
  itemsDone: number;
  itemsTotal: number;
  quizAvg: number | null;
  quizzesPassed: number;
  quizzesTotal: number;
  accuracyAvg: number | null;
  seconds: number;
  cells: Record<string, ReportCell>;
};

export type PathReport = {
  id: string;
  title: string;
  columns: ReportColumn[];
  learners: LearnerReport[];
  summary: {
    learnerCount: number;
    completedCount: number;
    avgCompletionPct: number | null;
    avgQuizPct: number | null;
    avgAccuracyPct: number | null;
  };
};

const round1 = (n: number) => Math.round(n * 10) / 10;

function mean(values: number[]): number | null {
  return values.length ? round1(values.reduce((a, b) => a + b, 0) / values.length) : null;
}

export function buildPathReport(input: PathReportInput): PathReport {
  const { path } = input;
  const courses = [...path.courses].sort((a, b) => a.position - b.position);
  const steps = path.steps;

  // Column order: a course, its quizzes, then steps placed after that course (by seq).
  type Entry = { sort: [number, number, number, number]; col: ReportColumn };
  const entries: Entry[] = [];
  for (const c of courses) {
    entries.push({ sort: [c.position, 0, 0, 0], col: { key: `course:${c.course_id}`, kind: "course", title: c.title } });
    c.quizzes.forEach((q, i) =>
      entries.push({ sort: [c.position, 0, 1, i], col: { key: `quiz:${q.lesson_id}`, kind: "quiz", title: q.title } })
    );
  }
  for (const s of steps) {
    entries.push({ sort: [s.after_course_position, 1, s.seq, 0], col: { key: `step:${s.id}`, kind: "step", title: s.title } });
  }
  entries.sort((a, b) => a.sort[0] - b.sort[0] || a.sort[1] - b.sort[1] || a.sort[2] - b.sort[2] || a.sort[3] - b.sort[3]);
  const columns = entries.map((e) => e.col);

  // Deleted checks never count.
  const results = input.results.filter((r) => r.deleted_at == null);
  const quizLessonIds = new Set(courses.flatMap((c) => c.quizzes.map((q) => q.lesson_id)));

  const learners: LearnerReport[] = input.learners.map((l) => {
    const myAssign = new Map(input.assignments.filter((a) => a.user_id === l.id).map((a) => [a.course_id, a]));
    const myResults = results.filter((r) => r.user_id === l.id);
    const myProgress = input.stepProgress.filter((p) => p.user_id === l.id);

    const state = evaluateLearnerPath({
      courses: courses.map((c) => ({ course_id: c.course_id, position: c.position, status: myAssign.get(c.course_id)?.status ?? null })),
      steps: steps.map((s) => ({ id: s.id, after_course_position: s.after_course_position, seq: s.seq, pass_mark: s.pass_mark })),
      results: myResults,
      progress: myProgress,
    });

    const cells: Record<string, ReportCell> = {};
    let seconds = 0;
    for (const c of courses) {
      const a = myAssign.get(c.course_id);
      const progress = a?.progress as { completed_lessons?: string[] } | null | undefined;
      const lessonSet = new Set(c.lessonIds);
      const lessonsDone = new Set((progress?.completed_lessons ?? []).filter((id) => lessonSet.has(id))).size;
      const times = readTimeSpent(a?.progress);
      for (const id of c.lessonIds) seconds += times[id] ?? 0;
      const status = a?.status === "completed" ? "completed" : a?.status === "in_progress" ? "in_progress" : "not_started";
      cells[`course:${c.course_id}`] = {
        kind: "course",
        status,
        completedAt: status === "completed" ? (a?.completed_at ?? null) : null,
        lessonsDone,
        lessonsTotal: c.lessonIds.length,
      };
    }

    const quizBests: number[] = [];
    let quizzesPassed = 0;
    for (const lessonId of quizLessonIds) {
      const attempts = input.quizAttempts.filter((q) => q.user_id === l.id && q.lesson_id === lessonId);
      if (attempts.length === 0) {
        cells[`quiz:${lessonId}`] = { kind: "quiz", status: "not_attempted", bestPct: null, attempts: 0 };
        continue;
      }
      const best = round1(Math.max(...attempts.map((q) => q.percentage ?? 0)));
      const passed = attempts.some((q) => q.passed);
      if (passed) quizzesPassed++;
      quizBests.push(best);
      cells[`quiz:${lessonId}`] = { kind: "quiz", status: passed ? "passed" : "failed", bestPct: best, attempts: attempts.length };
    }

    const accBests: number[] = [];
    for (const s of steps) {
      const mine = myResults.filter((r) => r.step_id === s.id);
      const ev = state.evaluations.get(s.id)!;
      const best = mine.length ? round1(Math.max(...mine.map((r) => r.accuracy)) * 100) : null;
      if (best !== null) accBests.push(best);
      cells[`step:${s.id}`] = {
        kind: "step",
        status: best !== null ? "scored" : ev.signedOff ? "signed_off" : "not_started",
        bestPct: best,
        attempts: mine.length,
      };
    }

    const itemsTotal = state.courseTotal + state.stepTotal;
    const itemsDone = state.courseDone + state.stepDone;
    return {
      id: l.id,
      name: l.name,
      email: l.email,
      completionPct: itemsTotal ? round1((itemsDone / itemsTotal) * 100) : 0,
      itemsDone,
      itemsTotal,
      quizAvg: mean(quizBests),
      quizzesPassed,
      quizzesTotal: quizLessonIds.size,
      accuracyAvg: mean(accBests),
      seconds,
      cells,
    };
  });

  learners.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  const nonNull = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null);
  return {
    id: path.id,
    title: path.title,
    columns,
    learners,
    summary: {
      learnerCount: learners.length,
      completedCount: learners.filter((l) => l.itemsTotal > 0 && l.itemsDone === l.itemsTotal).length,
      avgCompletionPct: mean(learners.map((l) => l.completionPct)),
      avgQuizPct: mean(nonNull(learners.map((l) => l.quizAvg))),
      avgAccuracyPct: mean(nonNull(learners.map((l) => l.accuracyAvg))),
    },
  };
}
