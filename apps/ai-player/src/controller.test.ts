import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Assignment, BlockChange, HostApi } from "./api/client.js";
import { PlayerController } from "./controller.js";

const player: Assignment = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Pip",
  persona: "Cheerful.",
  rules: "",
  model_id: "fixture/model",
  // Nothing listens here: the body never joins, so only the journal is exercised.
  game_host: "127.0.0.1",
  game_port: 1,
  game_version: "26.1",
  mc_username: "PipTheHelper",
  mc_auth: "offline",
  instructors: [],
  tasks: [],
  run: true,
  version: 1,
};
const change = (n: number): BlockChange => ({
  id: `00000000-0000-4000-8000-00000000010${n}`,
  action: "dig",
  position: { x: n, y: 64, z: 0 },
  dimension: "overworld",
  before: "stone",
  after: "air",
  task: "Mine",
  at: "2026-12-10T08:00:00.000Z",
});

describe("player controller block journal on stop", () => {
  it("writes unsent changes to disk before the final flush, and removes them once sent", async () => {
    const dir = await mkdtemp(join(tmpdir(), "controller-"));
    const file = join(dir, "block-journal", `${player.id}.json`);
    let release = () => {};
    const outage = new Promise<void>((resolve) => {
      release = resolve;
    });
    const api = {
      assignments: async () => ({ players: [], poll_after_ms: 2000 }),
      report: async () => {},
      pending: async () => [],
      post: async () => {},
      ownerChat: async () => {},
      think: async () => {
        throw new Error("no model in this test");
      },
      blockChanges: async () => {
        // CraftLayer is unreachable: the request hangs until the test lets it through.
        await outage;
      },
      memories: async () => [],
      remember: async () => {},
    } satisfies HostApi;
    try {
      // Changes left over from the last run.
      await mkdir(join(dir, "block-journal"), { recursive: true });
      await writeFile(file, JSON.stringify([change(1), change(2)]));
      const controller = new PlayerController(player, {
        api,
        stateDir: dir,
        log: () => {},
      });
      await controller.start();
      // Loaded on start and the file removed.
      await expect(stat(file)).rejects.toThrow();

      let stopped = false;
      const stopping = controller.stop("test").then(() => {
        stopped = true;
      });
      // stop() writes the file before its final flush, which hangs on the network.
      for (let i = 0; i < 500; i++) {
        if (await stat(file).catch(() => null)) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(stopped).toBe(false);
      // The final flush is stuck on the network, as during an outage: the
      // changes are already on disk, so a SIGKILL now would lose nothing.
      const saved = JSON.parse(await readFile(file, "utf8")) as BlockChange[];
      expect(saved.map((c) => c.position.x)).toEqual([1, 2]);
      expect((await stat(file)).mode & 0o777).toBe(0o600);

      release();
      await stopping;
      // Sent, so nothing is left to keep.
      await expect(stat(file)).rejects.toThrow();
    } finally {
      release();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
