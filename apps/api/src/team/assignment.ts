/** Pure choice of the next operator for round robin (tested without a database). */
export interface AssignmentCandidate {
  id: string;
  openAssigned: number;
  lastAssignedAt: Date | null;
}

/**
 * The operator with the fewest open conversations below the cap; on a tie, whoever got a
 * conversation longest ago (never assigned = first). null when everybody is at the cap.
 */
export function pickAssignee(
  candidates: AssignmentCandidate[],
  maxOpenPerOperator: number,
): string | null {
  const eligible = candidates.filter((c) => c.openAssigned < maxOpenPerOperator);
  eligible.sort(
    (a, b) =>
      a.openAssigned - b.openAssigned ||
      (a.lastAssignedAt?.getTime() ?? 0) - (b.lastAssignedAt?.getTime() ?? 0) ||
      a.id.localeCompare(b.id),
  );
  return eligible[0]?.id ?? null;
}
