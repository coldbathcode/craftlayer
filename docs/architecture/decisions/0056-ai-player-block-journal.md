# ADR 0056 — The AI player's block journal

Status: adopted 2026-12-10 for master plan step G5 ([issue #27](https://github.com/coldbathcode/craftlayer/issues/27)). Carries out owner decision 11 ("every change journaled") and extends [ADR 0053](0053-ai-player-records-and-hosts.md) (records and worker hosts) and [ADR 0054](0054-ai-player-worker-and-agents.md) (the worker).

## Context

Decision 11 gives the AI player free run of the world on the condition that every block it changes is journaled: where, what was there, what it became and which task it was doing, so the owner can review what it did and repair it. G5 was built without the journal. The skills (`mine`, `place`) and the pathfinder (digging through, scaffolding) changed blocks with no record. The journal must exist before the supervised family-world session in G10.

## Decision

1. **Capture on the worker, at the bot.** `BlockJournal` (`apps/ai-player/src/body/journal.ts`) wraps the bot's own `dig`, `placeBlock` and `_placeBlockWithOptions` once the body connects. Every caller goes through these, including the pathfinder. It reads the block before the call and again after the call finishes. It records only when the call finished and the block's name changed, as the worker sees it. The task is the brain's current goal (the instruction or master task), otherwise its activity.
2. **Buffer and resend.** Changes wait on the worker and go out with the regular flush, in batches of up to 50, oldest first. A failed batch stays and is resent. Each change carries a worker-chosen UUID, and the API ignores an id it already has, so a lost acknowledgement does not duplicate rows. At most 5,000 changes wait. Past that the oldest are dropped and counted, and the player posts a transcript note saying how many were lost. A batch CraftLayer refuses in a way that will always repeat (400, 404, 409, 413 or 422, for example a change that fails validation or a player this host no longer runs) is set aside instead of resent: the worker logs the count and the refusal code and posts a transcript note, so one bad batch cannot stall the queue. Network errors, timeouts, 401, 403, 429 and 5xx stay retryable. Waiting changes live in memory. When the player stops (from CraftLayer, on lost contact, or when the host shuts down on SIGTERM or SIGINT), whatever is still unsent is first written to `<state dir>/block-journal/<player id>.json` (mode 0600, written to a temporary file and renamed), so a shutdown grace period that ends during the final flush loses nothing. The final flush then runs after one already running, and the file is written again (or removed when nothing is left). Callers that ask for a flush while one runs share a single follow-up flush, so an outage does not queue one attempt per caller. The next start of that player on that host loads the file, sends those changes first and removes it. A crash or `SIGKILL` still loses what was waiting since the last flush ([issue #29](https://github.com/coldbathcode/craftlayer/issues/29)).
3. **Storage.** SQL 0044 adds `ai_player_block_changes` (tenant RLS). It has position, dimension, before and after block names, action (`dig`/`place`), task, the worker's time and CraftLayer's time. The runtime role gets `SELECT, INSERT` only, so nothing in CraftLayer edits or prunes the journal. Rows go with the player when an adult removes it (the same rule as spending history; the removal audit event stays).
4. **Routes.**
   - `POST /api/v1/ai-player-host/players/:id/block-changes`: the host's bearer token, and only for a player assigned to that host.
   - `GET /api/v1/ai-players/:id/block-changes?before=<seq>`: newest first, 200 per page, with `next_before` for older pages. It needs `ai_player:manage` in the player's project.
   - SDK: `aiPlayerClient(...).blockJournal(id, before?)`.
5. **Screen.** The AI player's **Block changes** tab lists the changes in plain words (for example "Broke oak log", "Placed oak planks (was short grass)"). It shows the coordinates, the dimension outside the overworld, and what the player was doing, with **Show older changes** for more. Rows already shown stay while the first page is refreshed, and older pages continue from the oldest row shown, so new changes arriving while an adult scrolls back cannot push rows out of view. If more new changes arrive than one page holds, the tab starts again from the newest page and its cursor.

## Consequences

- The journal is the worker's view. A dig the server reverted is still listed, which errs toward listing too much. Blocks changed some other way (an item used on a block, fluids, fire, explosions, crops trampled while walking) are not caught. The skills do not do those on purpose.
- The journal grows without limit. Choosing a retention period is a separate decision, as for management operations (ADR 0028).
- No repair or undo is offered. The journal says what to repair, and the backup remains the recovery path.
- No MCP tool reads the journal yet.
