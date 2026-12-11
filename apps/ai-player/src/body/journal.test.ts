import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type BlockChange, Refused } from "../api/client.js";
import {
  BlockJournal,
  JOURNAL_BATCH,
  JOURNAL_BUFFER,
  type JournalBot,
  permanentRefusal,
} from "./journal.js";

type Point = { x: number; y: number; z: number };
const key = (p: Point) =>
  `${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;

/** A stand-in world: dig turns a block to air, place puts the held block. */
function fakeBot(options: { refuse?: boolean; unchanged?: boolean } = {}) {
  const world = new Map<string, string>();
  const calls: string[] = [];
  const bot: JournalBot & { held: string } = {
    held: "cobblestone",
    game: { dimension: "minecraft:overworld" },
    blockAt: (p) => {
      const name = world.get(key(p));
      return name ? { name } : { name: "air" };
    },
    async dig(block, ...rest) {
      calls.push(`dig:${rest.length}`);
      if (options.refuse) throw new Error("Digging aborted");
      if (!options.unchanged) world.set(key(block.position), "air");
    },
    async placeBlock(reference, face) {
      calls.push("place");
      if (options.refuse) throw new Error("Server refused to place");
      const p = {
        x: reference.position.x + face.x,
        y: reference.position.y + face.y,
        z: reference.position.z + face.z,
      };
      if (!options.unchanged) world.set(key(p), bot.held);
    },
  };
  return { bot, world, calls };
}

const at = new Date("2026-12-10T08:00:00.000Z");

describe("block journal (decision 11)", () => {
  it("records a dig with where, before, after and the task, and still digs", async () => {
    const { bot, world, calls } = fakeBot();
    world.set("10,64,-3", "oak_log");
    const journal = new BlockJournal({
      task: () => "Collect 3 oak logs",
      now: () => at,
    });
    journal.install(bot);
    await bot.dig(
      { position: { x: 10.2, y: 64, z: -2.5 }, name: "oak_log" },
      true as never,
    );
    expect(calls).toEqual(["dig:1"]);
    const sent: BlockChange[][] = [];
    await journal.flush(async (c) => {
      sent.push(c);
    });
    expect(sent).toHaveLength(1);
    const [change] = sent[0] ?? [];
    expect(change).toMatchObject({
      action: "dig",
      position: { x: 10, y: 64, z: -3 },
      dimension: "minecraft:overworld",
      before: "oak_log",
      after: "air",
      task: "Collect 3 oak logs",
      at: at.toISOString(),
    });
    expect(change?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(journal.size).toBe(0);
  });

  it("records a place at the block across the face, including what was replaced", async () => {
    const { bot, world } = fakeBot();
    world.set("0,65,0", "short_grass");
    const journal = new BlockJournal({ task: () => "Build a wall" });
    journal.install(bot);
    await bot.placeBlock(
      { position: { x: 0, y: 64, z: 0 } },
      { x: 0, y: 1, z: 0 },
    );
    const sent: BlockChange[] = [];
    await journal.flush(async (c) => {
      sent.push(...c);
    });
    expect(sent).toEqual([
      expect.objectContaining({
        action: "place",
        position: { x: 0, y: 65, z: 0 },
        before: "short_grass",
        after: "cobblestone",
      }),
    ]);
  });

  it("keeps the task on one line, as the API requires, for a multi-line instruction", async () => {
    const { bot, world } = fakeBot();
    world.set("2,64,2", "dirt");
    let goal = "  Build a wall\nthen\tdig a moat\r\n";
    const journal = new BlockJournal({ task: () => goal });
    journal.install(bot);
    await bot.dig({ position: { x: 2, y: 64, z: 2 }, name: "dirt" });
    goal = "\n\t ";
    world.set("3,64,2", "dirt");
    await bot.dig({ position: { x: 3, y: 64, z: 2 }, name: "dirt" });
    const sent: BlockChange[] = [];
    await journal.flush(async (c) => {
      sent.push(...c);
    });
    // The API rejects control characters and blank tasks; one such change would block the journal.
    expect(sent.map((c) => c.task)).toEqual([
      "Build a wall then dig a moat",
      "Idle",
    ]);
  });

  it("records nothing when the call fails or the block did not change", async () => {
    for (const options of [{ refuse: true }, { unchanged: true }]) {
      const { bot, world } = fakeBot(options);
      world.set("1,1,1", "stone");
      const journal = new BlockJournal({ task: () => "Mine" });
      journal.install(bot);
      await bot
        .dig({ position: { x: 1, y: 1, z: 1 }, name: "stone" })
        .catch(() => {});
      await bot
        .placeBlock({ position: { x: 5, y: 5, z: 5 } }, { x: 1, y: 0, z: 0 })
        .catch(() => {});
      expect(journal.size).toBe(0);
    }
  });

  it("keeps a failed batch and sends it again, in order, without losing new changes", async () => {
    const { bot, world } = fakeBot();
    const journal = new BlockJournal({ task: () => "Dig a tunnel" });
    journal.install(bot);
    for (let i = 0; i < JOURNAL_BATCH + 5; i++) {
      world.set(`${i},10,0`, "stone");
      await bot.dig({ position: { x: i, y: 10, z: 0 }, name: "stone" });
    }
    await expect(
      journal.flush(async () => {
        throw new Error("CraftLayer unreachable");
      }),
    ).rejects.toThrow("unreachable");
    expect(journal.size).toBe(JOURNAL_BATCH + 5);

    const batches: BlockChange[][] = [];
    await journal.flush(async (c) => {
      batches.push(c);
      if (batches.length === 1) {
        // A change made while a batch is in flight is kept for the next one.
        world.set("99,10,0", "stone");
        await bot.dig({ position: { x: 99, y: 10, z: 0 }, name: "stone" });
      }
    });
    expect(batches.map((b) => b.length)).toEqual([JOURNAL_BATCH, 6]);
    expect(batches.flat().map((c) => c.position.x)).toEqual([
      ...Array.from({ length: JOURNAL_BATCH + 5 }, (_, i) => i),
      99,
    ]);
    expect(journal.size).toBe(0);
  });

  it("bounds the buffer and counts what it had to drop", async () => {
    const { bot, world } = fakeBot();
    const journal = new BlockJournal({ task: () => "Clear an area" });
    journal.install(bot);
    for (let i = 0; i < JOURNAL_BUFFER + 3; i++) {
      world.set(`${i},0,0`, "dirt");
      await bot.dig({ position: { x: i, y: 0, z: 0 }, name: "dirt" });
    }
    expect(journal.size).toBe(JOURNAL_BUFFER);
    expect(journal.dropped).toBe(3);
    const first: BlockChange[] = [];
    await journal.flush(async (c) => {
      if (!first.length) first.push(...c);
    });
    expect(first[0]?.position.x).toBe(3);
  });

  it("sets aside a batch CraftLayer refuses for good and sends the rest", async () => {
    const { bot, world } = fakeBot();
    const journal = new BlockJournal({ task: () => "Dig a tunnel" });
    journal.install(bot);
    for (let i = 0; i < JOURNAL_BATCH + 2; i++) {
      world.set(`${i},10,0`, "stone");
      await bot.dig({ position: { x: i, y: 10, z: 0 }, name: "stone" });
    }
    const batches: BlockChange[][] = [];
    await journal.flush(async (c) => {
      batches.push(c);
      if (batches.length === 1)
        throw new Refused(400, "VALIDATION_FAILED", "Invalid request.");
    });
    // The refused batch did not stall the queue: the next one was sent in the same flush.
    expect(batches.map((b) => b.length)).toEqual([JOURNAL_BATCH, 2]);
    expect(journal.size).toBe(0);
    expect(journal.refused).toBe(JOURNAL_BATCH);
    expect(journal.lastRefusal).toBe("VALIDATION_FAILED: Invalid request.");
  });

  it("keeps a batch on errors that may pass: network, auth, rate limit and server errors", async () => {
    expect(permanentRefusal(new Refused(404, "NOT_FOUND", "Gone"))).toBe(
      "NOT_FOUND: Gone",
    );
    for (const error of [
      new Error("fetch failed"),
      new Refused(401, "UNAUTHENTICATED", "Token revoked"),
      new Refused(429, "RATE_LIMITED", "Slow down"),
      new Refused(503, "UNAVAILABLE", "Try later"),
    ]) {
      expect(permanentRefusal(error)).toBeNull();
      const { bot, world } = fakeBot();
      world.set("1,1,1", "stone");
      const journal = new BlockJournal({ task: () => "Mine" });
      journal.install(bot);
      await bot.dig({ position: { x: 1, y: 1, z: 1 }, name: "stone" });
      await expect(
        journal.flush(async () => {
          throw error;
        }),
      ).rejects.toBe(error);
      expect(journal.size).toBe(1);
      expect(journal.refused).toBe(0);
    }
  });

  it("a flush during another flush waits for it and sends changes made meanwhile", async () => {
    const { bot, world } = fakeBot();
    const journal = new BlockJournal({ task: () => "Mine" });
    journal.install(bot);
    world.set("1,1,1", "stone");
    await bot.dig({ position: { x: 1, y: 1, z: 1 }, name: "stone" });
    let release = () => {};
    const sent: number[] = [];
    let calls = 0;
    const first = journal.flush(async (c) => {
      if (++calls > 1) throw new Error("CraftLayer unreachable");
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      sent.push(...c.map((x) => x.position.x));
    });
    // The think loop is mid-flush when the player stops; a change lands after the batch was taken.
    world.set("2,1,1", "stone");
    await bot.dig({ position: { x: 2, y: 1, z: 1 }, name: "stone" });
    let finished = false;
    const final = journal
      .flush(async (c) => {
        sent.push(...c.map((x) => x.position.x));
      })
      .then(() => {
        finished = true;
      });
    await new Promise((resolve) => setTimeout(resolve, 10));
    // Before the fix the final flush returned at once, and stop() saved or discarded too early.
    expect(finished).toBe(false);
    release();
    await expect(first).rejects.toThrow("unreachable");
    await final;
    expect(sent).toEqual([1, 2]);
    expect(journal.size).toBe(0);
  });

  it("saves what is still waiting on stop and restores it, oldest first, on the next start", async () => {
    const dir = await mkdtemp(join(tmpdir(), "journal-"));
    const file = join(dir, "block-journal", "player.json");
    try {
      const { bot, world } = fakeBot();
      const journal = new BlockJournal({ task: () => "Build" });
      journal.install(bot);
      for (const x of [1, 2]) {
        world.set(`${x},1,1`, "stone");
        await bot.dig({ position: { x, y: 1, z: 1 }, name: "stone" });
      }
      await journal
        .flush(async () => {
          throw new Error("CraftLayer unreachable");
        })
        .catch(() => {});
      await journal.save(file);
      expect((await stat(file)).mode & 0o777).toBe(0o600);

      // A new worker run: one change is made before the saved ones are loaded.
      const next = fakeBot();
      const restarted = new BlockJournal({ task: () => "Build" });
      restarted.install(next.bot);
      next.world.set("3,1,1", "stone");
      await next.bot.dig({ position: { x: 3, y: 1, z: 1 }, name: "stone" });
      expect(await restarted.load(file)).toBe(2);
      await expect(stat(file)).rejects.toThrow();
      const sent: BlockChange[] = [];
      await restarted.flush(async (c) => {
        sent.push(...c);
      });
      expect(sent.map((c) => c.position.x)).toEqual([1, 2, 3]);

      // Nothing waiting: save leaves no file; a damaged file restores nothing.
      await restarted.save(file);
      await expect(stat(file)).rejects.toThrow();
      await writeFile(file, "{not json");
      expect(await restarted.load(file)).toBe(0);
      expect(await new BlockJournal({ task: () => "" }).load(file)).toBe(0);
      await expect(readFile(file)).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("overlapping flushes during an outage share one follow-up attempt", async () => {
    const { bot, world } = fakeBot();
    const journal = new BlockJournal({ task: () => "Mine" });
    journal.install(bot);
    world.set("1,1,1", "stone");
    await bot.dig({ position: { x: 1, y: 1, z: 1 }, name: "stone" });
    let attempts = 0;
    let fail = (_: Error) => {};
    const send = async () => {
      attempts++;
      if (attempts === 1)
        await new Promise<void>((_, reject) => {
          fail = reject;
        });
      else throw new Error("CraftLayer unreachable");
    };
    const first = journal.flush(send);
    // The pending poll (every 2 s) and the think loop keep asking while a request times out.
    const callers = Array.from({ length: 20 }, () => journal.flush(send));
    fail(new Error("timed out"));
    const results = await Promise.allSettled([first, ...callers]);
    // One running attempt and one shared follow-up, not one per caller.
    expect(attempts).toBe(2);
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(journal.size).toBe(1);
    // A later flush starts afresh.
    await journal.flush(async () => {});
    expect(journal.size).toBe(0);
  });

  it("writes the saved file atomically and counts only changes it added on load", async () => {
    const dir = await mkdtemp(join(tmpdir(), "journal-"));
    const file = join(dir, "player.json");
    try {
      const { bot, world } = fakeBot();
      const journal = new BlockJournal({ task: () => "Build" });
      journal.install(bot);
      world.set("1,1,1", "stone");
      await bot.dig({ position: { x: 1, y: 1, z: 1 }, name: "stone" });
      await journal.save(file);
      // No temporary file is left beside it.
      expect(await readdir(dir)).toEqual(["player.json"]);
      // The same change is still waiting here, so loading adds nothing.
      expect(await journal.load(file)).toBe(0);
      expect(journal.size).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
