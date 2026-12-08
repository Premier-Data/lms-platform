/**
 * SportsCode XML window length (end - start, seconds) for a master carrying the `__lms_xml_window`
 * marker (see grade.ts). LMS-owned; xml-compare.ts (the dashboard copy) is not touched.
 *
 * Source: the 26 distinct XML masters in the dashboard's accuracy_checks.xml_master, read-only
 * (.agents/tasks/window-per-stat/window-table.md).
 *
 * - Original SportsCode instances (numeric <ID>): 15,943 of 16,007 football instances are 10 s, so
 *   10 s is the default. The table lists only stats whose modal length is not 10 s.
 * - Hand-added or edited instances (GUID <ID>, from the dashboard's XML editor): 55 of 59 are 0 s
 *   (start = end), so they get 0 s. Dashboard check 1055's 01:42 Through Ball is one of them.
 *
 * Not constant, reported rather than hidden:
 * - Corners: 20 s in 50 instances, 10 s in 26 (different masters, never mixed in one). Corners have a
 *   fixed code-time offset (start + 5), so the length does not move their code time.
 * - Through Balls (plain): 0 s from a single instance, and that instance has a GUID id.
 * - 4 GUID instances are 1, 1, 3 and 4 s, not 0 s; 64 numeric-ID football instances are not 10 s
 *   (mostly 0 s). A start-time JSON master cannot carry those.
 * - AFL (one master) has per-stat lengths from 10 to 50 s. They are not applied: AFL uses the default.
 */
export const DEFAULT_XML_WINDOW_SECONDS = 10;

const WINDOW_SECONDS_BY_STAT: Record<string, number> = {
  "through balls": 0,
  corners: 20,
};

/**
 * Hand-added event rule, pending a user decision: an event whose uid is not numeric (a GUID from the
 * dashboard's XML editor) gets a 0 s window. To remove the rule, delete this function and its one
 * call in windowSecondsFor; the per-stat table and the default still apply.
 */
export function isHandAddedEvent(id: string | undefined): boolean {
  return id !== undefined && !/^\d+$/.test(id.trim());
}

/** Window length for an event. `id` is the event uid. */
export function windowSecondsFor(stat: string, id?: string): number {
  if (isHandAddedEvent(id)) return 0;
  return WINDOW_SECONDS_BY_STAT[stat.trim().toLowerCase()] ?? DEFAULT_XML_WINDOW_SECONDS;
}
