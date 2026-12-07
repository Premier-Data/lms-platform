"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  buildCourseImportTemplate,
  LESSON_TYPE_LABEL,
  parseCourseSheet,
  type CourseImportResult,
  type ImportedCourse,
} from "@/lib/course-import";

type Category = { id: string; name: string };

/** Button + dialog for bulk-creating courses, modules and lessons from a sheet. */
export function CourseImportButton() {
  const router = useRouter();
  const supabase = createClient();

  const [open, setOpen] = useState(false);
  const [sheetUrl, setSheetUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<CourseImportResult | null>(null);
  const [existingTitles, setExistingTitles] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<{ courses: number; modules: number; lessons: number } | null>(null);

  function reset() {
    setSheetUrl("");
    setLoading(false);
    setImporting(false);
    setProgress("");
    setError("");
    setResult(null);
    setDone(null);
  }

  function close() {
    const finished = done !== null;
    setOpen(false);
    reset();
    if (finished) router.refresh();
  }

  async function loadExistingTitles() {
    const { data } = await supabase.from("courses").select("title");
    setExistingTitles(
      new Set((data ?? []).map((c) => String(c.title).trim().toLowerCase()))
    );
  }

  async function loadCsv(csv: string) {
    await loadExistingTitles();
    const parsed = parseCourseSheet(csv);
    setResult(parsed);
    if (parsed.courses.length === 0 && parsed.errors.length === 0) {
      setError("No courses were found in that sheet.");
    }
  }

  async function loadFromLink() {
    setError("");
    setResult(null);
    setLoading(true);
    try {
      const res = await fetch("/api/admin/import-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: sheetUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || "Couldn't load the sheet.");
      else await loadCsv(data.csv as string);
    } catch {
      setError("Couldn't load the sheet. Try again or upload a CSV.");
    }
    setLoading(false);
  }

  async function loadFromFile(file: File) {
    setError("");
    setResult(null);
    try {
      await loadCsv(await file.text());
    } catch {
      setError("Couldn't read that file.");
    }
  }

  function downloadTemplate() {
    const blob = new Blob(["\uFEFF" + buildCourseImportTemplate()], {
      type: "text/csv;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "course-import-template.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const all = result?.courses ?? [];
  const isExisting = (c: ImportedCourse) =>
    existingTitles.has(c.title.trim().toLowerCase());
  const toCreate = all.filter((c) => !isExisting(c));
  const skipped = all.length - toCreate.length;

  const countModules = (cs: ImportedCourse[]) =>
    cs.reduce((n, c) => n + c.modules.length, 0);
  const countLessons = (cs: ImportedCourse[]) =>
    cs.reduce(
      (n, c) => n + c.modules.reduce((m, mod) => m + mod.lessons.length, 0),
      0
    );

  async function ensureCategories(names: string[]): Promise<Map<string, string>> {
    // name (lowercase) -> id, creating any that don't exist yet.
    const map = new Map<string, string>();
    if (names.length === 0) return map;
    const res = await fetch("/api/admin/categories");
    if (res.ok) {
      const data = await res.json();
      for (const c of (data.categories ?? []) as Category[]) {
        map.set(c.name.trim().toLowerCase(), c.id);
      }
    }
    for (const name of names) {
      const key = name.toLowerCase();
      if (map.has(key)) continue;
      const created = await fetch("/api/admin/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (created.ok) {
        const data = await created.json();
        map.set(key, data.category.id);
      }
    }
    return map;
  }

  async function runImport() {
    if (toCreate.length === 0) return;
    setImporting(true);
    setError("");

    let courseCount = 0;
    let moduleCount = 0;
    let lessonCount = 0;

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("You are not signed in.");

      const allCategoryNames = Array.from(
        new Map(
          toCreate.flatMap((c) => c.categories).map((n) => [n.toLowerCase(), n])
        ).values()
      );
      const categoryIds = await ensureCategories(allCategoryNames);

      for (const course of toCreate) {
        setProgress(`Creating "${course.title}"…`);

        const { data: created, error: courseErr } = await supabase
          .from("courses")
          .insert({
            title: course.title,
            description: course.description,
            status: "draft",
            created_by: user.id,
          })
          .select("id")
          .single();
        if (courseErr || !created) {
          throw new Error(
            `Could not create "${course.title}": ${courseErr?.message ?? "unknown error"}`
          );
        }
        courseCount++;

        const ids = course.categories
          .map((n) => categoryIds.get(n.toLowerCase()))
          .filter((id): id is string => Boolean(id));
        if (ids.length > 0) {
          await fetch("/api/admin/course-categories", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ course_id: created.id, category_ids: ids }),
          });
        }

        for (let mi = 0; mi < course.modules.length; mi++) {
          const mod = course.modules[mi];
          const { data: createdModule, error: modErr } = await supabase
            .from("modules")
            .insert({
              course_id: created.id,
              title: mod.title,
              description: mod.description,
              position: mi,
            })
            .select("id")
            .single();
          if (modErr || !createdModule) {
            throw new Error(
              `"${course.title}" was created, but module "${mod.title}" failed: ${modErr?.message ?? "unknown error"}`
            );
          }
          moduleCount++;

          if (mod.lessons.length > 0) {
            const { error: lessonErr } = await supabase.from("lessons").insert(
              mod.lessons.map((l, li) => ({
                module_id: createdModule.id,
                title: l.title,
                lesson_type: l.type,
                position: li,
              }))
            );
            if (lessonErr) {
              throw new Error(
                `"${course.title}" > "${mod.title}": lessons failed: ${lessonErr.message}`
              );
            }
            lessonCount += mod.lessons.length;
          }
        }
      }

      setDone({ courses: courseCount, modules: moduleCount, lessons: lessonCount });
    } catch (e) {
      const partial =
        courseCount > 0
          ? ` (Created so far: ${courseCount} course${courseCount === 1 ? "" : "s"}, ${moduleCount} modules, ${lessonCount} lessons. Re-importing skips courses that now exist.)`
          : "";
      setError((e instanceof Error ? e.message : "Import failed.") + partial);
    }
    setProgress("");
    setImporting(false);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
      >
        <FileSpreadsheet size={18} />
        Import courses
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 p-5">
              <h2 className="text-lg font-semibold text-slate-900">
                Import courses
              </h2>
              <button
                type="button"
                onClick={close}
                disabled={importing}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {done ? (
                <div className="rounded-xl bg-green-50 p-5 text-center">
                  <CheckCircle2 size={28} className="mx-auto text-green-600" />
                  <p className="mt-2 font-semibold text-green-800">
                    Import complete
                  </p>
                  <p className="mt-1 text-sm text-green-700">
                    Created {done.courses} course{done.courses === 1 ? "" : "s"},{" "}
                    {done.modules} module{done.modules === 1 ? "" : "s"} and{" "}
                    {done.lessons} lesson{done.lessons === 1 ? "" : "s"}. They
                    are saved as drafts. Open each lesson to add its content.
                  </p>
                </div>
              ) : (
                <>
                  <p className="text-sm text-slate-500">
                    Create whole courses, with their modules and lessons, from
                    a spreadsheet. Courses are created as drafts and lessons
                    start empty.
                  </p>

                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-800">
                        1. Download the template
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Fill it in using the same columns. It includes
                        instructions and an example.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={downloadTemplate}
                      className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      <Download size={15} />
                      Download template
                    </button>
                  </div>

                  <p className="-mb-2 text-sm font-semibold text-slate-800">
                    2. Load your completed sheet
                  </p>

                  <div className="space-y-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-500">
                        Google Sheets link{" "}
                        <span className="text-slate-400">
                          (shared as &ldquo;Anyone with the link can view&rdquo;)
                        </span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="url"
                          value={sheetUrl}
                          onChange={(e) => setSheetUrl(e.target.value)}
                          placeholder="https://docs.google.com/spreadsheets/d/…"
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-pd-red"
                        />
                        <button
                          type="button"
                          onClick={loadFromLink}
                          disabled={!sheetUrl.trim() || loading || importing}
                          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {loading && <Loader2 size={15} className="animate-spin" />}
                          Load
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 text-sm">
                      <span className="text-slate-400">or</span>
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 font-medium text-slate-700 hover:bg-slate-50">
                        <Upload size={15} />
                        Upload a CSV file
                        <input
                          type="file"
                          accept=".csv,text/csv"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) loadFromFile(f);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  {error}
                </div>
              )}

              {!done && result && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-x-2 text-sm">
                    <CheckCircle2 size={16} className="text-green-600" />
                    <span className="font-medium text-slate-800">
                      {toCreate.length} course{toCreate.length === 1 ? "" : "s"}{" "}
                      to create &middot; {countModules(toCreate)} modules
                      &middot; {countLessons(toCreate)} lessons
                    </span>
                    {skipped > 0 && (
                      <span className="text-amber-600">
                        &middot; {skipped} skipped (already exist)
                      </span>
                    )}
                    {result.errors.length > 0 && (
                      <span className="text-red-600">
                        &middot; {result.errors.length} row
                        {result.errors.length === 1 ? "" : "s"} skipped
                      </span>
                    )}
                  </div>

                  {all.length > 0 && (
                    <div className="max-h-72 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
                      {all.map((c) => {
                        const exists = isExisting(c);
                        return (
                          <div
                            key={c.title}
                            className={exists ? "opacity-50" : ""}
                          >
                            <p className="text-sm font-semibold text-slate-900">
                              {c.title}
                              {exists && (
                                <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                                  already exists, skipped
                                </span>
                              )}
                              {c.categories.map((cat) => (
                                <span
                                  key={cat}
                                  className="ml-2 rounded-full bg-pd-red/10 px-2 py-0.5 text-[11px] font-medium text-pd-red"
                                >
                                  {cat}
                                </span>
                              ))}
                            </p>
                            <ul className="mt-1 space-y-1 pl-3">
                              {c.modules.map((m) => (
                                <li key={m.title} className="text-xs">
                                  <span className="font-medium text-slate-700">
                                    {m.title}
                                  </span>
                                  {m.lessons.length > 0 && (
                                    <span className="text-slate-400">
                                      {" "}
                                      &mdash;{" "}
                                      {m.lessons
                                        .map(
                                          (l) =>
                                            `${l.title} (${LESSON_TYPE_LABEL[l.type]})`
                                        )
                                        .join(", ")}
                                    </span>
                                  )}
                                </li>
                              ))}
                              {c.modules.length === 0 && (
                                <li className="text-xs text-slate-400">
                                  No modules
                                </li>
                              )}
                            </ul>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {result.errors.length > 0 && (
                    <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl bg-red-50 p-3 text-xs text-red-700">
                      {result.errors.map((e, i) => (
                        <p key={i}>
                          {e.row > 0 ? `Row ${e.row}: ` : ""}
                          {e.message}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 p-5">
              {progress && (
                <span className="mr-auto truncate text-xs text-slate-500">
                  {progress}
                </span>
              )}
              <button
                type="button"
                onClick={close}
                disabled={importing}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {done ? "Close" : "Cancel"}
              </button>
              {!done && (
                <button
                  type="button"
                  onClick={runImport}
                  disabled={toCreate.length === 0 || importing}
                  className="inline-flex items-center gap-2 rounded-xl bg-pd-red px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-pd-red-hover disabled:opacity-50"
                >
                  {importing && <Loader2 size={16} className="animate-spin" />}
                  {importing
                    ? "Importing..."
                    : `Import ${toCreate.length || ""} course${toCreate.length === 1 ? "" : "s"}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
