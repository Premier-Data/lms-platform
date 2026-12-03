// Stat-scope filter for "specific stats" path steps: keep only the instances
// whose stat is one of the category's stats. Uses the dashboard's own
// "same base action" rule (copied in ./xml-compare), so "Crosses" and
// "Crosses Successful" count as the same stat.
import { sameBaseAction, type Instance } from "./xml-compare";

export function filterInstancesToStats(
  instances: Instance[],
  stats: readonly string[]
): Instance[] {
  const wanted = stats.map((s) => s.trim()).filter((s) => s.length > 0);
  return instances.filter((i) => wanted.some((s) => sameBaseAction(i.stat, s)));
}
