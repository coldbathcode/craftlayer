import { expect, it } from "vitest";
import { blockPlace, describeBlockChange } from "./block-changes.js";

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
