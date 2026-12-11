import { describe, expect, it } from "vitest";
import {
  blockPlace,
  describeBlockChange,
  mergeBlockChanges,
} from "./block-changes.js";

const base = {
  position: { x: 10, y: -59, z: -3 },
  dimension: "minecraft:overworld",
};

it("says what the AI player did to a block in plain words", () => {
  expect(
    describeBlockChange({
      ...base,
      action: "dig",
      before: "oak_log",
      after: "air",
    }),
  ).toBe("Broke oak log");
  expect(
    describeBlockChange({
      ...base,
      action: "place",
      before: "air",
      after: "cobblestone",
    }),
  ).toBe("Placed cobblestone");
  expect(
    describeBlockChange({
      ...base,
      action: "place",
      before: "short_grass",
      after: "oak_planks",
    }),
  ).toBe("Placed oak planks (was short grass)");
});

it("shows the dimension only outside the overworld", () => {
  const change = { action: "dig" as const, before: "stone", after: "air" };
  expect(blockPlace({ ...base, ...change })).toBe("10, -59, -3");
  expect(
    blockPlace({ ...base, ...change, dimension: "minecraft:the_nether" }),
  ).toBe("10, -59, -3 (the nether)");
});

describe("Block changes paging", () => {
  const row = (seq: number) => ({ seq });
  const rows = (from: number, to: number) =>
    Array.from({ length: from - to + 1 }, (_, i) => row(from - i));
  const seqs = (view: { rows: { seq: number }[] }) =>
    view.rows.map((c) => c.seq);

  it("does not skip rows pushed off the refreshed first page after Show older", () => {
    // First page 10..6, older page 5..1 (pages of 5 here).
    let view = mergeBlockChanges(
      null,
      { changes: rows(10, 6), next_before: 6 },
      "latest",
    );
    view = mergeBlockChanges(
      view,
      { changes: rows(5, 1), next_before: null },
      "older",
    );
    // Three changes arrive; the refresh no longer contains 8..6.
    view = mergeBlockChanges(
      view,
      { changes: rows(13, 9), next_before: 9 },
      "latest",
    );
    expect(seqs(view)).toEqual(rows(13, 1).map((c) => c.seq));
    expect(view.next).toBeNull();
  });

  it("keeps paging from the oldest row shown, not from the refreshed page", () => {
    let view = mergeBlockChanges(
      null,
      { changes: rows(10, 6), next_before: 6 },
      "latest",
    );
    view = mergeBlockChanges(
      view,
      { changes: rows(12, 8), next_before: 8 },
      "latest",
    );
    expect(seqs(view)).toEqual(rows(12, 6).map((c) => c.seq));
    expect(view.next).toBe(6);
    view = mergeBlockChanges(
      view,
      { changes: rows(5, 1), next_before: null },
      "older",
    );
    expect(seqs(view)).toEqual(rows(12, 1).map((c) => c.seq));
  });

  it("starts again from a refreshed page that does not reach the rows shown", () => {
    let view = mergeBlockChanges(
      null,
      { changes: rows(10, 6), next_before: 6 },
      "latest",
    );
    view = mergeBlockChanges(
      view,
      { changes: rows(5, 1), next_before: null },
      "older",
    );
    // More new changes than one page: 20..16, with 15..11 unseen in between.
    view = mergeBlockChanges(
      view,
      { changes: rows(20, 16), next_before: 16 },
      "latest",
    );
    expect(seqs(view)).toEqual(rows(20, 16).map((c) => c.seq));
    expect(view.next).toBe(16);
  });
});
