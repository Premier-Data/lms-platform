// Pass-mark hook. No thresholds are applied yet: a step with no pass mark
// (null or undefined) always counts as met. Adding thresholds later is a
// change to this function plus an admin field for path_accuracy_steps.pass_mark.
export function meetsPassMark(
  accuracy: number,
  passMark: number | null | undefined
): boolean {
  if (passMark === null || passMark === undefined) return true;
  return accuracy >= passMark;
}
