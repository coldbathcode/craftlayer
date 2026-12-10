import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Vec3 } from "vec3";
import { z } from "zod";
import { type BlockChange, Refused } from "../api/client.js";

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
 * Statuses that mean CraftLayer will refuse the same batch every time (invalid
 * changes, or a player this host no longer runs). Network errors, timeouts,
 * 401/403, 429 and 5xx are worth retrying; these are not.
 */
const PERMANENT = new Set([400, 404, 409, 413, 422]);

/** The reason CraftLayer will never take this batch, or null when a retry may work. */
export function permanentRefusal(error: unknown): string | null {
  if (error instanceof Refused && PERMANENT.has(error.status))
    return `${error.code}: ${error.message}`.slice(0, 300);
  return null;
}

/** What a saved journal file holds; checked on load so a damaged file is ignored. */
const savedChanges = z.array(
  z.object({
    id: z.string(),
    action: z.enum(["dig", "place"]),
    position: z.object({ x: z.number(), y: z.number(), z: z.number() }),
    dimension: z.string(),
    before: z.string(),
    after: z.string(),
    task: z.string(),
    at: z.string(),
  }),
);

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
  #refused = 0;
  #lastRefusal: string | null = null;
  #flushing: Promise<void> | null = null;
  /** The one follow-up flush shared by everyone who asked during a running flush. */
  #again: Promise<void> | null = null;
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
  /** Changes set aside because CraftLayer refused their batch for good. */
  get refused(): number {
    return this.#refused;
  }
  /** Why the last batch was set aside. */
  get lastRefusal(): string | null {
    return this.#lastRefusal;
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
    this.#trim();
  }

  /**
   * Sends waiting changes in batches, oldest first. A batch that fails stays at
   * the front and is sent again on the next flush; the API ignores ids it has.
   * A batch CraftLayer refuses for good (see `permanentRefusal`) is set aside
   * and counted instead, so it cannot stall the queue. Callers that ask while a
   * flush runs share one follow-up flush, which starts when the running one
   * ends and sends what is left. So a final flush on stop covers changes made
   * during the earlier one, and overlapping callers during an outage make at
   * most one extra attempt instead of queueing one each.
   */
  async flush(send: (changes: BlockChange[]) => Promise<void>): Promise<void> {
    if (this.#flushing) {
      this.#again ??= this.#flushing
        .catch(() => {})
        .then(() => {
          this.#again = null;
          return this.flush(send);
        });
      return this.#again;
    }
    const run = this.#send(send);
    this.#flushing = run;
    try {
      await run;
    } finally {
      if (this.#flushing === run) this.#flushing = null;
    }
  }
  async #send(send: (changes: BlockChange[]) => Promise<void>) {
    while (this.#pending.length) {
      const batch = this.#pending.slice(0, JOURNAL_BATCH);
      try {
        await send(batch);
      } catch (error) {
        const reason = permanentRefusal(error);
        if (reason === null) throw error;
        this.#refused += batch.length;
        this.#lastRefusal = reason;
      }
      // Changes may have been added (or dropped) while sending; remove only what was sent.
      const sent = new Set(batch.map((c) => c.id));
      this.#pending = this.#pending.filter((c) => !sent.has(c.id));
    }
  }

  /**
   * Writes the changes still waiting to `file` (owner-only), or removes the file
   * when none wait. Called when the player stops, so a restart can send them.
   * The file is written beside it and renamed into place, so a crash while
   * writing leaves the previous file, never a damaged one.
   */
  async save(file: string): Promise<void> {
    if (!this.#pending.length) {
      await rm(file, { force: true });
      return;
    }
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const temporary = `${file}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(this.#pending), { mode: 0o600 });
    await rename(temporary, file);
  }

  /**
   * Puts changes saved by `save` back in front of the queue (they are older) and
   * removes the file. A missing or unreadable file restores nothing. Returns how
   * many were added (ids already waiting are not counted).
   */
  async load(file: string): Promise<number> {
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
      throw error;
    }
    let saved: BlockChange[] = [];
    try {
      saved = savedChanges.parse(JSON.parse(text));
    } catch {
      saved = [];
    }
    const known = new Set(this.#pending.map((c) => c.id));
    const added = saved.filter((c) => !known.has(c.id));
    this.#pending = [...added, ...this.#pending];
    this.#trim();
    await rm(file, { force: true });
    return added.length;
  }
  #trim() {
    if (this.#pending.length > JOURNAL_BUFFER) {
      const extra = this.#pending.length - JOURNAL_BUFFER;
      this.#pending.splice(0, extra);
      this.#dropped += extra;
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
