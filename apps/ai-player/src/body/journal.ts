import { randomUUID } from "node:crypto";
import { Vec3 } from "vec3";
import type { BlockChange } from "../api/client.js";

type Point = { x: number; y: number; z: number };

/** The parts of a Mineflayer bot the journal wraps; tests supply their own. */
export interface JournalBot {
  blockAt(position: Vec3): { name: string } | null;
  game?: { dimension?: string };
  dig(
    block: { position: Point; name: string },
    ...rest: never[]
  ): Promise<void>;
  placeBlock(reference: { position: Point }, face: Point): Promise<void>;
  _placeBlockWithOptions?: (
    reference: { position: Point },
    face: Point,
    options?: never,
  ) => Promise<void>;
}

/** At most this many changes wait on the worker; past it the oldest are dropped and counted. */
export const JOURNAL_BUFFER = 5000;
/** The most the API accepts in one batch. */
export const JOURNAL_BATCH = 50;

/**
 * Decision 11: every block the AI player changes is journaled (where, what was
 * there, what it became, which task). Wraps the bot's own dig and place calls, so
 * skills and the pathfinder's digging and scaffolding are all covered. Only a
 * call that finished and left the block different, as the worker sees it, is
 * recorded.
 */
export class BlockJournal {
  #pending: BlockChange[] = [];
  #dropped = 0;
  #flushing = false;
  readonly #task: () => string;
  readonly #now: () => Date;
  constructor(options: { task: () => string; now?: () => Date }) {
    this.#task = options.task;
    this.#now = options.now ?? (() => new Date());
  }

  /** Changes waiting to be sent. */
  get size(): number {
    return this.#pending.length;
  }
  /** Changes lost because the buffer was full (CraftLayer unreachable for long). */
  get dropped(): number {
    return this.#dropped;
  }

  install(bot: JournalBot): void {
    const dig = bot.dig.bind(bot);
    bot.dig = async (block, ...rest) => {
      const at = cell(block.position);
      const before = bot.blockAt(at)?.name ?? block.name;
      await dig(block, ...rest);
      this.#record(bot, "dig", at, before);
    };
    const place = bot.placeBlock.bind(bot);
    bot.placeBlock = async (reference, face) => {
      const at = cell(reference.position, face);
      const before = bot.blockAt(at)?.name ?? "unknown";
      await place(reference, face);
      this.#record(bot, "place", at, before);
    };
    const withOptions = bot._placeBlockWithOptions?.bind(bot);
    if (withOptions)
      bot._placeBlockWithOptions = async (reference, face, options) => {
        const at = cell(reference.position, face);
        const before = bot.blockAt(at)?.name ?? "unknown";
        await withOptions(reference, face, options);
        this.#record(bot, "place", at, before);
      };
  }

  #record(
    bot: JournalBot,
    action: BlockChange["action"],
    at: Vec3,
    before: string,
  ) {
    const after = bot.blockAt(at)?.name;
    if (!after || after === before) return;
    this.#pending.push({
      id: randomUUID(),
      action,
      position: { x: at.x, y: at.y, z: at.z },
      dimension: (bot.game?.dimension || "unknown").slice(0, 64),
      before: before.slice(0, 64),
      after: after.slice(0, 64),
      task: oneLine(this.#task()).slice(0, 200) || "Idle",
      at: this.#now().toISOString(),
    });
    if (this.#pending.length > JOURNAL_BUFFER) {
      const extra = this.#pending.length - JOURNAL_BUFFER;
      this.#pending.splice(0, extra);
      this.#dropped += extra;
    }
  }

  /**
   * Sends waiting changes in batches, oldest first. A batch that fails stays at
   * the front and is sent again on the next flush; the API ignores ids it has.
   */
  async flush(send: (changes: BlockChange[]) => Promise<void>): Promise<void> {
    if (this.#flushing) return;
    this.#flushing = true;
    try {
      while (this.#pending.length) {
        const batch = this.#pending.slice(0, JOURNAL_BATCH);
        await send(batch);
        // Changes may have been added (or dropped) while sending; remove only what was sent.
        const sent = new Set(batch.map((c) => c.id));
        this.#pending = this.#pending.filter((c) => !sent.has(c.id));
      }
    } finally {
      this.#flushing = false;
    }
  }
}

/**
 * Goals can be multi-line (dashboard instructions, master task goals), but the
 * API takes the task as one non-blank line. A change it refuses would stay at
 * the front of the queue and block the journal, so control characters become
 * spaces here.
 */
function oneLine(text: string | null | undefined): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping them is the point
  return (text ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
}

function cell(position: Point, face: Point = { x: 0, y: 0, z: 0 }): Vec3 {
  return new Vec3(
    Math.floor(position.x + face.x),
    Math.floor(position.y + face.y),
    Math.floor(position.z + face.z),
  );
}
