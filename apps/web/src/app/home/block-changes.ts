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
