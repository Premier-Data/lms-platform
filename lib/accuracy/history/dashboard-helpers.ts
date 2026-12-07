// Helpers copied from the dashboard's accuracy-checks page (lines 109 to 165). A snippet drift
// test (dashboard-helpers.test.ts) compares each function with the dashboard source.
export function pct(v: number) {
  return `${(v * 100).toFixed(1)}%`;
}

// Accuracy color bands: 90%+ green, 80-89.99% yellow, 70-79.99% orange,
// below 70% red.
export function accColor(a: number) {
  if (a >= 0.9) return "text-emerald-600";
  if (a >= 0.8) return "text-yellow-500";
  if (a >= 0.7) return "text-orange-500";
  return "text-red-600";
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-AU", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

// Friday to Thursday weeks. The key is the ISO date (YYYY-MM-DD, UTC) of that week's Friday,
// so keys sort chronologically as plain strings.
export function fridayWeekStart(iso: string): Date {
  const d = new Date(iso);
  const date = new Date(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  );
  // Days since the most recent Friday. getUTCDay: Sun=0..Sat=6, Fri=5.
  const back = (date.getUTCDay() - 5 + 7) % 7;
  date.setUTCDate(date.getUTCDate() - back);
  return date;
}

export function fridayWeekKey(iso: string): string {
  return fridayWeekStart(iso).toISOString().slice(0, 10);
}

// Label a Friday-week key as its "Fri dd Mon - Thu dd Mon" range.
export function fridayWeekLabel(key: string): string {
  const m = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return key;
  const fri = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const thu = new Date(fri);
  thu.setUTCDate(fri.getUTCDate() + 6);
  const fmt = (dt: Date) =>
    dt.toLocaleDateString("en-AU", {
      day: "2-digit",
      month: "short",
      timeZone: "UTC",
    });
  return `${fmt(fri)} \u2013 ${fmt(thu)}`;
}
