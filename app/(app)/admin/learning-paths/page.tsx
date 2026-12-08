"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { NotifyModal } from "@/components/notify-modal";
import {
  CollapsibleGroup,
  CollapsibleSection,
} from "@/components/collapsible-section";
import {
  Loader2,
  Plus,
  Pencil,
  Trash2,
  X,
  UserPlus,
  GripVertical,
  Search,
  Check,
  Route,
  Bell,
  Target,
  Star,
  Gamepad2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
  buildListItems,
  summarizeSteps,
  type ListStepInput,
  type ListStepKind,
} from "@/lib/accuracy/list-items";
import { toEntries, type PathEntry } from "@/lib/accuracy/path-assembly";

type Course = { id: string; title: string; status: string };
type PathCourse = {
  id: string;
  path_id: string;
  course_id: string;
  position: number;
  courses: Course | Course[] | null;
};
type Path = {
  id: string;
  title: string;
  description: string | null;
  courses: PathCourse[];
  accuracy_steps?: ListStepInput[];
  assignment_count: number;
  created_at: string;
};
type User = { id: string; email: string; full_name: string };
type LibraryItem = {
  id: string;
  kind: ListStepKind;
  title: string;
  hasMaster: boolean;
};
type RemovedGraded = { item_id: string; title: string; results: number };


const STEP_STYLE: Record<
  ListStepKind,
  { icon: typeof Target; chip: string; badge: string }
> = {
  specific_stats: {
    icon: Target,
    chip: "bg-blue-50 text-blue-800 ring-blue-200",
    badge: "bg-blue-600",
  },
  golden_accuracy: {
    icon: Star,
    chip: "bg-amber-50 text-amber-800 ring-amber-200",
    badge: "bg-amber-500",
  },
  practice: {
    icon: Gamepad2,
    chip: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    badge: "bg-emerald-600",
  },
};

export default function LearningPathsPage() {
  const supabase = createClient();
  const ta = useTranslations("accuracySteps");

  const [paths, setPaths] = useState<Path[]>([]);
  const [allCourses, setAllCourses] = useState<Course[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);

  // Create/Edit modal
  const [showEditor, setShowEditor] = useState(false);
  const [editPath, setEditPath] = useState<Path | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editEntries, setEditEntries] = useState<PathEntry[]>([]);
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>([]);
  const [removedGraded, setRemovedGraded] = useState<RemovedGraded[] | null>(null);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);

  // Assign modal
  const [assignPath, setAssignPath] = useState<Path | null>(null);
  const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set());
  const [userSearch, setUserSearch] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [assignMessage, setAssignMessage] = useState("");
  // Users already on the path (shown highlighted, can't be re-selected)
  const [assignedIds, setAssignedIds] = useState<Set<string>>(new Set());
  const [loadingAssigned, setLoadingAssigned] = useState(false);

  // "x users assigned" list
  const [viewPath, setViewPath] = useState<Path | null>(null);
  const [viewList, setViewList] = useState<
    { user_id: string; assigned_at: string | null }[]
  >([]);
  const [viewSearch, setViewSearch] = useState("");
  const [loadingView, setLoadingView] = useState(false);

  // Notify
  const [notifyPath, setNotifyPath] = useState<Path | null>(null);

  // Delete
  const [deletePath, setDeletePath] = useState<Path | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);

    const [pathsRes, coursesRes, usersRes, itemsRes] = await Promise.all([
      fetch("/api/admin/learning-paths"),
      supabase
        .from("courses")
        .select("id, title, status")
        .order("title", { ascending: true }),
      fetch("/api/admin/users"),
      fetch("/api/admin/accuracy/items"),
    ]);

    if (pathsRes.ok) {
      const d = await pathsRes.json();
      setPaths(d.paths ?? []);
    }

    setAllCourses(coursesRes.data ?? []);

    if (itemsRes.ok) {
      const d = await itemsRes.json();
      setLibraryItems(d.items ?? []);
    }

    if (usersRes.ok) {
      const d = await usersRes.json();
      setUsers(d.users ?? []);
    }

    setLoading(false);
  }

  function openCreate() {
    setEditPath(null);
    setEditTitle("");
    setEditDescription("");
    setEditEntries([]);
    setRemovedGraded(null);
    setSaveError("");
    setShowEditor(true);
  }

  function openEdit(path: Path) {
    setEditPath(path);
    setEditTitle(path.title);
    setEditDescription(path.description ?? "");
    setEditEntries(
      toEntries(
        path.courses.map((pc) => ({
          course_id: pc.course_id,
          position: pc.position,
        })),
        (path.accuracy_steps ?? []).filter(
          (s): s is ListStepInput & { item_id: string } => Boolean(s.item_id)
        )
      )
    );
    setRemovedGraded(null);
    setSaveError("");
    setShowEditor(true);
  }

  async function handleSave(confirmRemoveResults = false) {
    if (!editTitle.trim()) return;
    setSaving(true);
    setSaveError("");

    const body = {
      id: editPath?.id,
      title: editTitle.trim(),
      description: editDescription.trim() || null,
      entries: editEntries,
      ...(confirmRemoveResults ? { confirm_remove_results: true } : {}),
    };

    const res = await fetch("/api/admin/learning-paths", {
      method: editPath ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    setSaving(false);
    if (res.ok) {
      setShowEditor(false);
      loadData();
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 409 && Array.isArray(data.steps)) {
      setRemovedGraded(data.steps as RemovedGraded[]);
      return;
    }
    setSaveError((data.error as string) ?? "Could not save the learning path");
  }

  async function handleDelete() {
    if (!deletePath) return;
    setDeleting(true);
    await fetch(`/api/admin/learning-paths?id=${deletePath.id}`, {
      method: "DELETE",
    });
    setDeleting(false);
    setDeletePath(null);
    loadData();
  }

  async function fetchAssigned(pathId: string) {
    const res = await fetch(
      `/api/admin/learning-paths/assign?path_id=${pathId}`
    );
    if (!res.ok) return [];
    const d = await res.json();
    return (d.assignments ?? []) as {
      user_id: string;
      assigned_at: string | null;
    }[];
  }

  async function openAssign(path: Path) {
    setAssignPath(path);
    setSelectedUsers(new Set());
    setUserSearch("");
    setAssignMessage("");
    setAssignedIds(new Set());
    setLoadingAssigned(true);
    const list = await fetchAssigned(path.id);
    setAssignedIds(new Set(list.map((a) => a.user_id)));
    setLoadingAssigned(false);
  }

  async function openAssignedList(path: Path) {
    setViewPath(path);
    setViewSearch("");
    setViewList([]);
    setLoadingView(true);
    setViewList(await fetchAssigned(path.id));
    setLoadingView(false);
  }

  async function handleAssign() {
    if (!assignPath || selectedUsers.size === 0) return;
    setAssigning(true);
    setAssignMessage("");

    const res = await fetch("/api/admin/learning-paths/assign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path_id: assignPath.id,
        user_ids: Array.from(selectedUsers),
      }),
    });

    const data = await res.json();
    setAssigning(false);

    if (res.ok) {
      setAssignMessage(
        `${data.assigned_paths} assigned, ${data.assigned_courses} courses allocated` +
          (data.emailed > 0 ? `, ${data.emailed} emailed` : "") +
          (data.email_error ? `. Email not sent: ${data.email_error}` : "") +
          "."
      );
      loadData();
      setTimeout(() => {
        setAssignPath(null);
        setAssignMessage("");
      }, data.email_error ? 6000 : 1500);
    }
  }

  function entryKey(entry: PathEntry): string {
    return entry.type === "course"
      ? `course:${entry.course_id}`
      : `item:${entry.item_id}`;
  }

  function addEntry(entry: PathEntry) {
    setRemovedGraded(null);
    setEditEntries((prev) => [...prev, entry]);
  }

  function removeEntry(idx: number) {
    setRemovedGraded(null);
    setEditEntries((prev) => prev.filter((_, i) => i !== idx));
  }

  function moveEntry(idx: number, direction: "up" | "down") {
    setRemovedGraded(null);
    const arr = [...editEntries];
    const newIdx = direction === "up" ? idx - 1 : idx + 1;
    if (newIdx < 0 || newIdx >= arr.length) return;
    [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
    setEditEntries(arr);
  }

  // Library items not yet in the path being edited.
  const availableItems = libraryItems.filter(
    (i) => !editEntries.some((e) => e.type === "accuracy" && e.item_id === i.id)
  );

  const filteredUsers = users.filter(
    (u) =>
      u.full_name.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.email.toLowerCase().includes(userSearch.toLowerCase())
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="animate-spin text-slate-400" size={28} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-8 flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Learning Paths
          </h1>
          <div className="mt-3 h-1 w-12 rounded-full bg-pd-red" />
          <p className="mt-4 text-slate-500">
            Create ordered course sequences for structured learning.
          </p>
        </div>

        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-pd-red px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-pd-red-hover"
        >
          <Plus size={18} />
          Create Path
        </button>
      </div>

      {/* Paths list */}
      {paths.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-pd-red/10">
            <Route size={28} className="text-pd-red" />
          </div>
          <h2 className="mt-4 font-semibold text-slate-900">
            No learning paths yet
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            Create your first learning path to structure course sequences.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
        <CollapsibleGroup
          storageKey="admin-learning-paths-open"
          ids={paths.map((p) => p.id)}
        >
          {paths.map((path) => {
            const courseNames = path.courses.map((pc) => {
              const c = Array.isArray(pc.courses)
                ? pc.courses[0]
                : pc.courses;
              return c?.title ?? "Unknown";
            });
            const steps = path.accuracy_steps ?? [];
            const listItems = buildListItems(
              path.courses.map((pc, i) => ({
                course_id: pc.course_id,
                position: pc.position,
                course: courseNames[i],
              })),
              steps
            );
            const summary = summarizeSteps(steps);

            const courseItems = listItems.filter(
              (it): it is Extract<typeof it, { type: "course" }> =>
                it.type === "course"
            );
            const stepItems = listItems.filter(
              (it): it is Extract<typeof it, { type: "step" }> =>
                it.type === "step"
            );
            // Accuracy steps grouped by round, keeping path order.
            const stepGroups: { name: string; items: typeof stepItems }[] = [];
            for (const it of stepItems) {
              const name = it.step.round_name || "Other";
              const g = stepGroups.find((x) => x.name === name);
              if (g) g.items.push(it);
              else stepGroups.push({ name, items: [it] });
            }
            const countText = [
              `${courseItems.length} course${courseItems.length !== 1 ? "s" : ""}`,
              `${summary.total} accuracy step${summary.total !== 1 ? "s" : ""}`,
              `${path.assignment_count} user${path.assignment_count !== 1 ? "s" : ""} assigned`,
            ].join(" \u00B7 ");

            return (
              <CollapsibleSection
                key={path.id}
                id={path.id}
                defaultOpen={false}
                title={path.title}
                subtitle={path.description}
                summary={countText}
                actions={
                  <>
                    <button
                      onClick={() => openAssign(path)}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-pd-red transition hover:bg-pd-red/5"
                    >
                      <UserPlus size={16} />
                      Assign
                    </button>
                    <button
                      onClick={() => setNotifyPath(path)}
                      disabled={path.assignment_count === 0}
                      title={
                        path.assignment_count === 0
                          ? "Assign learners first"
                          : "E-mail learners on this path"
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Bell size={16} />
                      Notify
                    </button>
                    <button
                      onClick={() => openEdit(path)}
                      aria-label={`Edit ${path.title}`}
                      className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      onClick={() => setDeletePath(path)}
                      aria-label={`Delete ${path.title}`}
                      className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                }
              >
                <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  {summary.total > 0 && (
                    <span>
                      {ta("listSummary", { count: summary.total })} (
                      {summary.byKind
                        .map((k) => `${k.count} ${ta(k.kind).toLowerCase()}`)
                        .join(", ")}
                      )
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => openAssignedList(path)}
                    disabled={path.assignment_count === 0}
                    className="font-medium text-slate-500 underline-offset-2 transition hover:text-pd-red hover:underline disabled:cursor-default disabled:text-slate-400 disabled:no-underline"
                  >
                    {path.assignment_count} user
                    {path.assignment_count !== 1 ? "s" : ""} assigned
                  </button>
                </div>

                {listItems.length === 0 ? (
                  <p className="text-sm text-slate-400">
                    No courses or accuracy steps in this path yet.
                  </p>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    {courseItems.length > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Courses ({courseItems.length})
                        </h4>
                        <ol className="space-y-1">
                          {courseItems.map((it) => (
                            <li
                              key={it.key}
                              className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-slate-800 hover:bg-slate-50"
                            >
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-pd-red text-[11px] font-bold text-white">
                                {it.n}
                              </span>
                              {it.course}
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                    {stepItems.length > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                          Accuracy steps ({stepItems.length})
                        </h4>
                        <div className="space-y-3">
                          {stepGroups.map((g) => (
                            <div key={g.name}>
                              <p className="mb-1 text-xs font-semibold text-slate-600">
                                {g.name}{" "}
                                <span className="font-normal text-slate-400">
                                  ({g.items.length})
                                </span>
                              </p>
                              <ol className="space-y-1">
                                {g.items.map((it) => {
                                  const s = it.step;
                                  const style = STEP_STYLE[s.kind];
                                  const Icon = style.icon;
                                  return (
                                    <li
                                      key={it.key}
                                      title={[ta(s.kind), s.round_name, s.category_name]
                                        .filter(Boolean)
                                        .join(" \u00B7 ")}
                                      className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-slate-800 hover:bg-slate-50"
                                    >
                                      <span
                                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ${style.badge}`}
                                      >
                                        {it.n}
                                      </span>
                                      <Icon
                                        size={13}
                                        className="shrink-0 text-slate-400"
                                      />
                                      <span className="min-w-0 flex-1 truncate">
                                        {s.title}
                                      </span>
                                      {s.has_master === false && (
                                        <span
                                          title={ta("noMasterTip")}
                                          className="shrink-0 rounded bg-slate-100 px-1 text-[10px] font-semibold uppercase text-slate-500"
                                        >
                                          {ta("noMaster")}
                                        </span>
                                      )}
                                    </li>
                                  );
                                })}
                              </ol>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </CollapsibleSection>
            );
          })}
        </CollapsibleGroup>
        </div>
      )}
      {/* Create/Edit Modal */}
      {showEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 p-6">
              <h2 className="text-lg font-semibold text-slate-900">
                {editPath ? "Edit Learning Path" : "Create Learning Path"}
              </h2>
              <button
                onClick={() => setShowEditor(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Path title
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="e.g. New Employee Onboarding"
                  className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-900 outline-none transition focus:border-pd-red"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Description (optional)
                </label>
                <textarea
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  rows={2}
                  className="mt-2 w-full resize-none rounded-xl border border-slate-300 px-4 py-3 text-slate-900 outline-none transition focus:border-pd-red"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-3">
                  {ta("pathItemsHeading")}
                </label>

                {/* Ordered path: courses and accuracy items picked from the library */}
                {editEntries.length > 0 && (
                  <div className="mb-4 space-y-2">
                    {editEntries.map((entry, idx) => {
                      const key = entryKey(entry);
                      const course =
                        entry.type === "course"
                          ? allCourses.find((c) => c.id === entry.course_id)
                          : null;
                      const item =
                        entry.type === "accuracy"
                          ? libraryItems.find((i) => i.id === entry.item_id)
                          : null;
                      const style = item ? STEP_STYLE[item.kind] : null;
                      const Icon = style?.icon;
                      return (
                        <div
                          key={key}
                          className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
                        >
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold text-white ${
                              style ? style.badge : "bg-pd-red"
                            }`}
                          >
                            {idx + 1}
                          </span>
                          {Icon && <Icon size={14} className="text-slate-500" />}
                          <span className="flex-1 text-sm font-medium text-slate-900">
                            {entry.type === "course"
                              ? (course?.title ?? "Unknown")
                              : (item?.title ?? "Unknown item")}
                            {item && (
                              <span className="ml-2 text-xs font-normal text-slate-500">
                                {ta(item.kind)}
                              </span>
                            )}
                            {item && !item.hasMaster && (
                              <span
                                title={ta("noMasterTip")}
                                className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800"
                              >
                                {ta("noMaster")}
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => moveEntry(idx, "up")}
                            disabled={idx === 0}
                            className="rounded p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            onClick={() => moveEntry(idx, "down")}
                            disabled={idx === editEntries.length - 1}
                            className="rounded p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                          >
                            ▼
                          </button>
                          <button
                            type="button"
                            onClick={() => removeEntry(idx)}
                            className="rounded p-1 text-slate-400 hover:text-red-500"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Available courses to add */}
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {ta("addCourses")}
                </p>
                <div className="space-y-1.5">
                  {allCourses
                    .filter(
                      (c) =>
                        !editEntries.some(
                          (e) => e.type === "course" && e.course_id === c.id
                        )
                    )
                    .map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => addEntry({ type: "course", course_id: c.id })}
                        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-slate-600 transition hover:bg-slate-50"
                      >
                        <Plus size={15} className="text-slate-400" />
                        {c.title}
                        <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                          {c.status}
                        </span>
                      </button>
                    ))}
                </div>

                {/* Available accuracy items (library) to add */}
                <div className="mb-1.5 mt-4 flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {ta("addAccuracyItems")}
                  </p>
                  <Link
                    href="/admin/accuracy"
                    className="text-xs font-medium text-pd-red hover:underline"
                  >
                    {ta("manageItems")}
                  </Link>
                </div>
                <div className="space-y-1.5">
                  {availableItems.length === 0 ? (
                    <p className="px-3 py-2 text-sm text-slate-400">
                      {ta("noAccuracyItems")}
                    </p>
                  ) : (
                    availableItems.map((i) => {
                      const Icon = STEP_STYLE[i.kind].icon;
                      return (
                        <button
                          key={i.id}
                          type="button"
                          onClick={() => addEntry({ type: "accuracy", item_id: i.id })}
                          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-slate-600 transition hover:bg-slate-50"
                        >
                          <Plus size={15} className="text-slate-400" />
                          <Icon size={14} className="text-slate-500" />
                          {i.title}
                          <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                            {ta(i.kind)}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {removedGraded && (
                  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                    <p className="font-medium">{ta("removeGradedTitle")}</p>
                    <ul className="mt-2 list-disc pl-5">
                      {removedGraded.map((g) => (
                        <li key={g.item_id}>
                          {ta("removeGradedItem", { title: g.title, count: g.results })}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2">{ta("removeGradedWarn")}</p>
                    <button
                      type="button"
                      onClick={() => handleSave(true)}
                      disabled={saving}
                      className="mt-3 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {ta("confirmRemoveSave")}
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 p-6">
              {saveError && (
                <p className="mr-auto text-sm text-red-600">{saveError}</p>
              )}
              <button
                onClick={() => setShowEditor(false)}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={() => handleSave()}
                disabled={saving || !editTitle.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-pd-red px-5 py-2.5 text-sm font-semibold text-white hover:bg-pd-red-hover disabled:opacity-50"
              >
                {saving && <Loader2 size={16} className="animate-spin" />}
                {editPath ? "Save Changes" : "Create Path"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Modal */}
      {assignPath && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 p-6">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Assign Learning Path
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {assignPath.title}
                </p>
              </div>
              <button
                onClick={() => setAssignPath(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X size={20} />
              </button>
            </div>

            <div className="border-b border-slate-200 p-4">
              <div className="relative">
                <Search
                  size={18}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search users..."
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-pd-red"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {loadingAssigned && (
                <p className="flex items-center gap-2 px-3 py-2 text-xs text-slate-400">
                  <Loader2 size={13} className="animate-spin" />
                  Checking who is already assigned…
                </p>
              )}
              {[...filteredUsers]
                .sort(
                  (a, b) =>
                    Number(assignedIds.has(b.id)) - Number(assignedIds.has(a.id))
                )
                .map((u) => {
                const already = assignedIds.has(u.id);
                const selected = already || selectedUsers.has(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    disabled={already}
                    title={already ? "Already assigned to this path" : undefined}
                    onClick={() => {
                      setSelectedUsers((prev) => {
                        const next = new Set(prev);
                        if (next.has(u.id)) next.delete(u.id);
                        else next.add(u.id);
                        return next;
                      });
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-3 text-left transition disabled:cursor-default ${
                      already
                        ? "bg-emerald-50"
                        : selected
                          ? "bg-pd-red/5"
                          : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {u.full_name || u.email}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {u.email}
                      </p>
                    </div>
                    {already && (
                      <span className="ml-2 mr-2 shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        Assigned
                      </span>
                    )}
                    <div
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                        already
                          ? "border-emerald-500 bg-emerald-500 text-white"
                          : selected
                            ? "border-pd-red bg-pd-red text-white"
                            : "border-slate-300"
                      }`}
                    >
                      {selected && <Check size={14} />}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-slate-200 p-6">
              {assignMessage && (
                <div className="mb-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
                  {assignMessage}
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-500">
                  {selectedUsers.size} new selected
                  {assignedIds.size > 0 && (
                    <span className="text-slate-400">
                      {" "}· {assignedIds.size} already assigned
                    </span>
                  )}
                </span>
                <button
                  onClick={handleAssign}
                  disabled={assigning || selectedUsers.size === 0}
                  className="inline-flex items-center gap-2 rounded-xl bg-pd-red px-4 py-2.5 text-sm font-semibold text-white hover:bg-pd-red-hover disabled:opacity-50"
                >
                  {assigning && <Loader2 size={16} className="animate-spin" />}
                  {assigning ? "Assigning..." : "Assign Path"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Assigned users list */}
      {viewPath && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 p-6">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Assigned users
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {viewPath.title} · {viewList.length} user
                  {viewList.length !== 1 ? "s" : ""}
                </p>
              </div>
              <button
                onClick={() => setViewPath(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X size={20} />
              </button>
            </div>

            <div className="border-b border-slate-200 p-4">
              <div className="relative">
                <Search
                  size={18}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={viewSearch}
                  onChange={(e) => setViewSearch(e.target.value)}
                  placeholder="Search assigned users..."
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-pd-red"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {loadingView ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="animate-spin text-slate-400" size={22} />
                </div>
              ) : (
                (() => {
                  const byId = new Map(users.map((u) => [u.id, u]));
                  const rows = viewList
                    .map((a) => ({ ...a, user: byId.get(a.user_id) }))
                    .filter((r) => {
                      const s = viewSearch.toLowerCase();
                      if (!s) return true;
                      return (
                        (r.user?.full_name ?? "").toLowerCase().includes(s) ||
                        (r.user?.email ?? "").toLowerCase().includes(s)
                      );
                    })
                    .sort((a, b) =>
                      (a.user?.full_name || a.user?.email || "~").localeCompare(
                        b.user?.full_name || b.user?.email || "~"
                      )
                    );
                  if (rows.length === 0) {
                    return (
                      <p className="py-10 text-center text-sm text-slate-400">
                        No users found.
                      </p>
                    );
                  }
                  return rows.map((r) => (
                    <div
                      key={r.user_id}
                      className="flex items-center justify-between rounded-xl px-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {r.user?.full_name || r.user?.email || "Unknown user"}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {r.user?.email ?? r.user_id}
                        </p>
                      </div>
                      {r.assigned_at && (
                        <span className="ml-3 shrink-0 text-xs text-slate-400">
                          {new Date(r.assigned_at).toLocaleDateString(undefined, {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                      )}
                    </div>
                  ));
                })()
              )}
            </div>

            <div className="flex justify-end border-t border-slate-200 p-4">
              <button
                onClick={() => {
                  const p = viewPath;
                  setViewPath(null);
                  openAssign(p);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-pd-red px-4 py-2.5 text-sm font-semibold text-white hover:bg-pd-red-hover"
              >
                <UserPlus size={16} />
                Assign more
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Notify */}
      {notifyPath && (
        <NotifyModal
          kind="path"
          id={notifyPath.id}
          title={notifyPath.title}
          users={users}
          onClose={() => setNotifyPath(null)}
        />
      )}

      {/* Delete confirmation */}
      {deletePath && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">
              Delete learning path?
            </h2>
            <p className="mt-3 text-sm text-slate-500">
              This will delete{" "}
              <span className="font-medium text-slate-700">
                {deletePath.title}
              </span>
              . Existing course assignments will remain but won&apos;t be
              sequenced.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setDeletePath(null)}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleting && <Loader2 size={16} className="animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
