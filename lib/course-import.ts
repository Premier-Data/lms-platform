// Parses a "course structure" spreadsheet (exported as CSV) into courses,
// modules and lessons that can be bulk-created.
//
// Columns (header names matched case-insensitively; extra columns ignored;
// any rows above the header row are skipped):
//
//   Course | Course Description | Category | Module | Module Description |
//   Lesson | Lesson Type
//
// - Course and Module cells may be left blank to repeat the value above
//   (fill-down), so a course/module name only has to be typed once.
// - Category: one or more category names separated by commas.
// - Lesson Type: Lesson, Video, Quiz, Assessment or Coding Drill
//   (blank = Lesson).
// - A row with a Module but no Lesson just creates the (empty) module.

import { parseCsv } from "@/lib/question-import";

export type ImportLessonType =
  | "lesson"
  | "video"
  | "quiz"
  | "assessment"
  | "coding_drill";

export type ImportedLesson = {
  title: string;
  type: ImportLessonType;
  row: number;
};

export type ImportedModule = {
  title: string;
  description: string | null;
  lessons: ImportedLesson[];
};

export type ImportedCourse = {
  title: string;
  description: string | null;
  categories: string[];
  modules: ImportedModule[];
};

export type CourseImportError = { row: number; message: string };

export type CourseImportResult = {
  courses: ImportedCourse[];
  errors: CourseImportError[];
};

export const COURSE_IMPORT_COLUMNS = [
  "Course",
  "Course Description",
  "Category",
  "Module",
  "Module Description",
  "Lesson",
  "Lesson Type",
];

export const LESSON_TYPE_LABEL: Record<ImportLessonType, string> = {
  lesson: "Lesson",
  video: "Video",
  quiz: "Quiz",
  assessment: "Assessment",
  coding_drill: "Coding Drill",
};

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normaliseLessonType(raw: string): ImportLessonType | null {
  const t = norm(raw);
  if (t === "" || ["lesson", "page", "pages", "content", "text", "reading"].includes(t)) {
    return "lesson";
  }
  if (t === "video") return "video";
  if (["quiz", "test", "knowledgecheck"].includes(t)) return "quiz";
  if (["assessment", "exam"].includes(t)) return "assessment";
  if (["codingdrill", "drill"].includes(t)) return "coding_drill";
  return null;
}

/** Parse the CSV text of a course structure sheet. */
export function parseCourseSheet(csv: string): CourseImportResult {
  const rows = parseCsv(csv);
  const errors: CourseImportError[] = [];

  // Header row = first row containing Course, Module and Lesson columns.
  let headerIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i].map(norm);
    if (
      cells.includes("course") &&
      cells.includes("module") &&
      cells.includes("lesson")
    ) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    return {
      courses: [],
      errors: [
        {
          row: 0,
          message:
            'Could not find a header row. The sheet needs "Course", "Module" and "Lesson" columns.',
        },
      ],
    };
  }

  const header = rows[headerIdx].map(norm);
  if (header.includes("question")) {
    return {
      courses: [],
      errors: [
        {
          row: headerIdx + 1,
          message:
            'This looks like a question sheet (it has a "Question" column). Use the question import inside a lesson instead.',
        },
      ],
    };
  }

  const col = (names: string[]) => header.findIndex((h) => names.includes(h));
  const cCourse = col(["course", "coursetitle", "coursename"]);
  const cCourseDesc = col(["coursedescription", "description"]);
  const cCategory = col(["category", "categories"]);
  const cModule = col(["module", "moduletitle", "modulename"]);
  const cModuleDesc = col(["moduledescription"]);
  const cLesson = col(["lesson", "lessontitle", "lessonname"]);
  const cType = col(["lessontype", "type"]);

  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");

  const courses: ImportedCourse[] = [];
  let currentCourse: ImportedCourse | null = null;
  let currentModule: ImportedModule | null = null;

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const rowNo = i + 1;
    if (r.every((c) => !c.trim())) continue;

    const courseTitle = cell(r, cCourse);
    const moduleTitle = cell(r, cModule);
    const lessonTitle = cell(r, cLesson);

    // New course (a blank Course cell continues the previous course).
    if (courseTitle) {
      const existing = courses.find(
        (c) => c.title.toLowerCase() === courseTitle.toLowerCase()
      );
      if (existing) {
        currentCourse = existing;
      } else {
        currentCourse = {
          title: courseTitle,
          description: null,
          categories: [],
          modules: [],
        };
        courses.push(currentCourse);
      }
      currentModule = null;
    }
    if (!currentCourse) {
      errors.push({ row: rowNo, message: "No course name (and none above to continue)." });
      continue;
    }

    // Course-level details: first non-empty value wins.
    const desc = cell(r, cCourseDesc);
    if (desc && !currentCourse.description) currentCourse.description = desc;
    const cats = cell(r, cCategory)
      .split(/[,;|]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const cat of cats) {
      if (!currentCourse.categories.some((c) => c.toLowerCase() === cat.toLowerCase())) {
        currentCourse.categories.push(cat);
      }
    }

    // New module (a blank Module cell continues the previous module).
    if (moduleTitle) {
      const existing = currentCourse.modules.find(
        (m) => m.title.toLowerCase() === moduleTitle.toLowerCase()
      );
      if (existing) {
        currentModule = existing;
      } else {
        currentModule = { title: moduleTitle, description: null, lessons: [] };
        currentCourse.modules.push(currentModule);
      }
    }
    if (currentModule) {
      const mDesc = cell(r, cModuleDesc);
      if (mDesc && !currentModule.description) currentModule.description = mDesc;
    }

    if (!lessonTitle) continue; // course/module-only row

    if (!currentModule) {
      errors.push({
        row: rowNo,
        message: `Lesson "${lessonTitle}" has no module (and none above to continue).`,
      });
      continue;
    }

    const typeRaw = cell(r, cType);
    const type = normaliseLessonType(typeRaw);
    if (!type) {
      errors.push({
        row: rowNo,
        message: `Unknown lesson type "${typeRaw}". Use Lesson, Video, Quiz, Assessment or Coding Drill.`,
      });
      continue;
    }

    currentModule.lessons.push({ title: lessonTitle, type, row: rowNo });
  }

  return { courses, errors };
}

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The downloadable template: instruction rows, header, and a worked example. */
export function buildCourseImportTemplate(): string {
  const instructions = [
    "COURSE IMPORT TEMPLATE - keep the header row below exactly as it is. Rows above the header are ignored.",
    "Each row is one lesson. Course and Module can be left blank to repeat the value from the row above.",
    "Lesson Type: Lesson | Video | Quiz | Assessment | Coding Drill (blank = Lesson). Category: one or more existing or new category names, separated by commas.",
    "Course Description and Module Description are optional (only the first one given for each course/module is used).",
    "Courses are created as DRAFTS. A course whose name already exists is skipped, so nothing is overwritten. Lessons are created empty; add content (and import quiz questions) afterwards.",
    "DELETE THE EXAMPLE ROWS below the header before importing, or they will be created as a real course.",
  ];

  const example: Record<string, string>[] = [
    {
      Course: "Football Fundamentals",
      "Course Description": "An introduction to the game for new analysts.",
      Category: "Football, Onboarding",
      Module: "What is Football?",
      "Module Description": "The basics of the sport.",
      Lesson: "The Game Explained",
      "Lesson Type": "Lesson",
    },
    { Lesson: "Match Overview", "Lesson Type": "Video" },
    { Lesson: "Knowledge Check", "Lesson Type": "Quiz" },
    {
      Module: "Basic Rules & Pitch Dimensions",
      "Module Description": "Laws of the game.",
      Lesson: "The Laws of the Game",
      "Lesson Type": "Lesson",
    },
    { Lesson: "Rules Quiz", "Lesson Type": "Quiz" },
    { Lesson: "Tagging Practice", "Lesson Type": "Coding Drill" },
  ];

  return [
    ...instructions.map(csvField),
    "",
    COURSE_IMPORT_COLUMNS.join(","),
    ...example.map((row) =>
      COURSE_IMPORT_COLUMNS.map((c) => csvField(row[c] ?? "")).join(",")
    ),
  ].join("\r\n");
}
