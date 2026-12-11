import type { AiPlayerBlockJournal } from "@craftlayer/contracts";

/** Plain words for the AI player's block journal (decision 11). */
type BlockChange = Pick<
  AiPlayerBlockJournal["changes"][number],
  "action" | "before" | "after" | "position" | "dimension"
>;

export const blockWords = (name: string) =>
  name.replace(/^minecraft:/, "").replace(/_/g, " ");

export function describeBlockChange(c: BlockChange): string {
  if (c.action === "dig") return `Broke ${blockWords(c.before)}`;
  const was = c.before === "air" ? "" : ` (was ${blockWords(c.before)})`;
  return `Placed ${blockWords(c.after)}${was}`;
}

/** Coordinates, plus the dimension when it is not the overworld. */
export function blockPlace(c: BlockChange): string {
  const where = `${c.position.x}, ${c.position.y}, ${c.position.z}`;
  return /(^|:)overworld$/.test(c.dimension)
    ? where
    : `${where} (${blockWords(c.dimension)})`;
}

type Page<C> = { changes: C[]; next_before: number | null };
/** What the Block changes tab shows: every row loaded so far, and where older ones start. */
export type BlockChangesView<C extends { seq: number }> = {
  rows: C[];
  next: number | null;
};

/**
 * Merges a page into the tab's rows without skipping any. Rows already shown are
 * kept, so a refreshed first page cannot push rows into a hole between it and
 * the older pages, and "Show older" keeps paging from the oldest row loaded.
 * If a refreshed first page does not reach the rows already shown (more new
 * changes arrived than one page holds), the tab starts again from that page,
 * so older rows are still reached through its cursor rather than silently
 * skipped.
 */
export function mergeBlockChanges<C extends { seq: number }>(
  view: BlockChangesView<C> | null,
  page: Page<C>,
  kind: "latest" | "older",
): BlockChangesView<C> {
  if (!view) return { rows: page.changes, next: page.next_before };
  if (kind === "latest") {
    const newestShown = Math.max(0, ...view.rows.map((c) => c.seq));
    const reaches = page.changes.some((c) => c.seq <= newestShown);
    if (page.next_before !== null && !reaches)
      return { rows: page.changes, next: page.next_before };
  }
  const bySeq = new Map<number, C>();
  for (const c of [...page.changes, ...view.rows]) bySeq.set(c.seq, c);
  const rows = [...bySeq.values()].sort((a, b) => b.seq - a.seq);
  return { rows, next: kind === "older" ? page.next_before : view.next };
}
