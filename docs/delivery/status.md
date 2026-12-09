# Current delivery status

Last updated: 2026-12-09.

**The [master plan](../MASTER_PLAN.md) now sets order and user outcome; its [status board](../plan/STATUS.md) is the quick view of where everything stands, and its [authorization section](../plan/STATUS.md#authorization-and-next-step) is the only current statement of what is authorized and what comes next.** This file keeps the detailed engineering checkpoint history; a "next" or authorization remark inside a dated entry below was true when written and may since have changed.

## Master plan A–C build-out — 2026-11-12

Built and verified locally, none of it deployed: live status, player names, the allowlist and asking-to-join reported by the bound node, with Allow/Ignore ([ADR 0046](../architecture/decisions/0046-live-status-and-knocks.md)); on, off and restart for one operator-named container ([ADR 0047](../architecture/decisions/0047-node-power.md)); remote MCP over Streamable HTTP holding no token ([ADR 0048](../architecture/decisions/0048-remote-mcp.md)); a nightly verified dump of the dashboard database; and the family screens at `/home` (B2, B3). Migrations 0035 and 0036. `pnpm check` PASS/0 (490 cases); `pnpm test:db` PASS/0 (245 cases/10 files); `pnpm test:family-ui` PASS (14 browser journeys against a contract-checked stand-in API); `pnpm test:db-backup` PASS (21 checks). Not yet: any of this on the VPS; a real Paper server or Docker engine through the new node paths; the screens against the real API in a browser; the `mcp` image build; B4. The VPS helper is running but has no control channel until the owner approves the one-minute restart. Details per step are in the [build log](build-log.md) and on the [status board](../plan/STATUS.md).

## Master plan D1 (nightly loop) — 2026-11-12

Added migration 0034 (`node_id` on backup occurrences, set once at start), signed backup poll/result purposes on the node transport, `BackupRecords.claimForNode`/`recordNodeResult`/`expireStale`, the gateway `BackupDispatch` service (off unless `CRAFTLAYER_NODE_BACKUPS=enabled`), and the agent's backup journal, runner and background worker with `infra/compose/game-backups.yml`. `pnpm check` PASS/0 (466 cases); `pnpm test:db` PASS/0 (243 cases/10 files). A bound node now takes the due nightly backup or "Back up now", re-reads the archive against its manifest and reports the hashes; the record becomes complete and verified. Never twice; nothing under an emergency stop; a cut-short backup turns saving back on and is recorded as interrupted. Not yet: deployed on the VPS (the family world still has no backup), a real Paper server through this path, deletion of expired archives, encryption, backing up a switched-off server. Next: owner steps for A2, then the D1 stack update and one verified "Back up now". See [ADR 0045](../architecture/decisions/0045-node-backups.md) and the [runbook](../development/backups.md).

## Master plan A2 (dispatch) — 2026-11-12

Added migration 0033 (`minecraft_server_nodes` bindings, `node_id` on server actions set once at dispatch, node credential ceiling 400 days), signed action poll/result purposes on the node transport, `NodeControl.admit`, `ServerActions.bindNode`/`claimForNode`/`recordNodeResult`, the gateway `ActionDispatch` service (off unless `CRAFTLAYER_NODE_ACTIONS=enabled`), `/api/v1/servers/{id}/node`, a Hosts-page binding panel, and the agent's action journal, runner and worker. `pnpm check` PASS/0 (459 cases); `pnpm test:db` PASS/0 (240 cases/10 files). Allow, remove, kick, message and save now reach a bound node and return the server's own words; power actions are answered as unavailable; nothing is dispatched under an emergency stop. Not yet: a real server through this path, live player lists from the node, lifecycle actions. See [ADR 0044](../architecture/decisions/0044-server-action-dispatch.md) and the [runbook](../development/server-actions.md).

## Master plan A1 (two-factor) — 2026-11-08

Added RFC 6238 two-factor sign-in for adults: `packages/auth/src/totp.ts` (verified against the RFC vectors), migration 0032 (`sessions.mfa_pending`, sealed `user_totp`, hashed single-use `user_totp_recovery`), pending sessions that can only finish signing in, `CRAFTLAYER_REQUIRE_MFA` forced-enrolment mode, `/api/v1/auth/mfa/*` routes, console screens, and a remote-management gate that now accepts private HTTPS plus required MFA. `pnpm test:db` PASS/0 (232 cases/10 files). A real defect found on the way: failed codes were audited inside the rolled-back transaction, so denials never reached the log; they are now written separately. The owner joined the VPS to Tailscale; the stack deployment follows the [runbook](../operations/vps-dashboard.md). See [ADR 0042](../architecture/decisions/0042-two-factor-sign-in.md).

## Master plan C3 — agents ask, adults approve, 2026-11-08

Added migration 0031 (`may_request` on agent tokens with a SQL allowlist, `minecraft_agent_requests` with forward-only state and an insert trigger that refuses kinds the token does not carry, reference-only outbox), the `AgentRequests` service, `/api/v1/servers/{id}/agent-requests` and decide/cancel routes, request tools and `list_my_requests` in `apps/mcp`, and a POST path in the MCP client. Approval creates the A3 server action under the deciding adult's authority with the request ID as idempotency key. `pnpm test:db` PASS/0 (230 cases/10 files); `pnpm test` PASS/0 (447 cases). A real defect was found and fixed: nesting an identity guard inside another blocked on the session row until the statement timeout. No agent request can reach a server until node dispatch exists. See [ADR 0041](../architecture/decisions/0041-agent-requests.md) and the [runbook](../development/agent-access.md).

## Master plan A3 (intake) — typed server actions, 2026-11-08

Added migration 0030 (`player:manage`, `server:control`, `minecraft_server_actions` with per-server fences, forward-only state, bounded evidence and a reference-only outbox), strict request contracts for allow/revoke/kick/say/save/start/stop/restart, the `ServerActions` service with idempotent replay, an eight-deep open queue, lifecycle ordering and cancel, and `/api/v1/servers/{id}/actions` routes. `claimNext`, `recordResult` and `expireStale` are composition-trusted for the coming node path and have no HTTP surface. `pnpm test:db` PASS/0 (226 cases/9 files) with the suite on its own database pair. No action reaches a server yet: requests show `awaiting_node` and expire after ten minutes. See [ADR 0040](../architecture/decisions/0040-server-action-intake.md) and the [runbook](../development/server-actions.md).

## Master plan D1 (archive library) — 2026-11-08

Added `createBackupArchive`, `verifyBackupArchive` and `restoreBackupArchive` to the node game-control library ([ADR 0039](../architecture/decisions/0039-backup-archive-consistency.md)). On the disposable pinned Paper server the opt-in check took a live backup with saving paused and flushed (68 files, 6.6 MB, 524 KB archive), re-hashed unchanged, verified the archive, restored it into a fresh directory, booted a server from the restored files in 20 s, read back the seeded allowlist and stopped cleanly. Not scheduled, not encrypted, not on the VPS; archives contain plugin secrets and stay on protected storage.

## Master plan D1 (records) — CL-F2-03 checkpoint B, 2026-11-08

Added migration 0029 (`backup:read`/`backup:manage`, append-only policy revisions with a constant `policy_id`, idempotent occurrences with forward-only state, backup records with set-once evidence and authored legal holds, a reference-only outbox, and `backup:read` for agent tokens), the `BackupRecords` service, `/api/v1/servers/{id}/backup-*` routes, Drizzle documentation tables and a read-only MCP `list_backups`. Effect-side `record*`/`scheduleDue` methods have no HTTP surface. `pnpm test:db` PASS/0 on its own disposable database pair (222 cases/8 files). Nothing saves, copies, restores or deletes; the family world still has no backup. See [ADR 0038](../architecture/decisions/0038-backup-records.md), [runbook](../development/backups.md) and the [status board](../plan/STATUS.md).

## Master plan A4 (plugin and reader) — knock to join, 2026-11-08

Added the `CraftLayerKnock` Paper plugin (`infra/minecraft/plugins/craftlayer-knock`), built by `scripts/minecraft/build-knock-plugin.mjs` with the system JDK against a booted server's own API jars, and `parseKnocks` in the node game-control library. The plugin records only allowlist refusals (name, account UUID, XUID for Bedrock, time; no addresses) and changes nothing. The opt-in real-server check now builds, installs and reboots with the plugin: it loaded without errors and the server stopped cleanly again. A real refusal has not yet been recorded by it; installation on the VPS waits for the A2 approval. See [ADR 0037](../architecture/decisions/0037-knock-to-join.md) and the [runbook](../development/game-control.md).

## Master plan A2 (library) — private game control, 2026-11-08

Added `apps/minecraft-node/src/game-control`: a bounded Source RCON client, Floodgate identity derivation, an atomic compare-and-swap `whitelist.json` store and `GameActions` (players, allow, revoke, kick, say, save, pause saving, stop) with fixed verbs, validated arguments and verification against the server's own listing. An opt-in `pnpm test:game-control` boots a disposable pinned Paper server locally and exercises every action; it passed, including a Bedrock allow by XUID that needed a second reload before the server saw the rewritten file. Nothing is installed on the VPS and no API, UI or MCP action calls this yet; see [ADR 0036](../architecture/decisions/0036-game-control-channel.md) and the [runbook](../development/game-control.md).

## Master plan C2 — read-only MCP server, 2026-11-08

Added `apps/mcp`: a stdio Model Context Protocol server on the official TypeScript SDK 1.32.2 with ten read-only tools that call the public API using an agent token, so the C1 scope, permission and audit rules apply unchanged. In-memory client/server tests plus a real stdio session against the rebuilt local prototype read the registered VPS playtest server, were refused outside the token's environment and failed immediately after revocation. The image build now copies the app manifest. No mutation tool, remote transport or Claude Desktop connection by the owner yet. See [runbook](../development/agent-access.md) and [status board](../plan/STATUS.md).

## Master plan C1 — agent tokens, 2026-11-08

Added migration 0028, `agent:connect`, the `agentTokenPermissions` allowlist and `narrowAgentAuthority` in core, agent-token authentication and management in `AuthService`, contracts, SDK client, `/api/v1/agent-tokens` routes and bearer acceptance on identity, server, node and deployment routes. Agents read only; they never exceed their creating adult, cannot mint agents, manage sessions, create organizations, use owner operations or obtain execution grants. Provider routes ignore agent bearers. Checks and limits are in the [build log](build-log.md); state on the [status board](../plan/STATUS.md). No UI, MCP server or agent action exists yet.

## Current operator checkpoint — CL-F25-03/P5, 2026-11-08

The owner supplied the players' Xbox gamertags and the iPad client version (26.60), and explicitly approved exposing only the Bedrock ports. The pinned Geyser build lists 26.60 among its supported Bedrock versions; that is a support claim, not proof of a join. Within this deployment only: backed up the edited files to a private timestamped directory on the host, gracefully stopped the instance (world saved, no OOM), bound only signaling TCP and game UDP 19133 to all IPv4 addresses, set `advertise-addresses` to the public address, wrote Floodgate-format allowlist entries, recorded the approval in the private operator record, and recreated only this container. Java stays on loopback. From outside: signaling TCP answers (HTTP 404, which is expected for a bare request), and Java 25585 and 25565 are closed. Allowlist enforcement, online authentication and resource limits are unchanged. The original `minecraft-java` container remains exited, and no other project's container was touched.

Two of the three gamertags resolved to XUIDs through the GeyserMC lookup that Floodgate itself uses, and their Floodgate UUIDs are allowlisted. The third gamertag is not in that cache, so it stays off the list until a real denied join logs its identity; it is not guessed. The dashboard observation script now refuses unless bindings exactly match the approved set, instead of requiring loopback. A fresh observation reads online, 0 players, allowlist enforced.

**Not yet verified:** a real iPad admission, a real denial, UDP session behaviour through the public address, new-world backup and isolated restore. No password exists for Bedrock servers; the allowlist with Xbox authentication is the admission control. Gamertags, XUIDs and the host address are private and stay out of Git.

## Previous operator checkpoint — CL-F25-03/P4, 2026-11-07

The separate playtest server is **running on the VPS with nobody admitted**. The owner completed the sudo storage step; all ten read-only preflight checks then passed, and a Codex session seeded the empty world and started only the owned Compose project. An independent Claude Code read-only review confirmed: Paper 26.3 answers Java status on VPS loopback with 0/5 players, online authentication and enforced empty allowlist, no OP, no RCON/query/management listener, non-root, read-only root, all capabilities dropped, 2 CPU/3 GiB limits, no restart policy and bounded ext4 storage. Geyser built-in signaling started without the earlier native-loader failure. The original `minecraft-java` container is still exited with unchanged identity, and the only baseline differences are this new container and another project's unrelated recreation of its own services.

The local dashboard now holds a second real read-only registration with truthful online/closed-allowlist state, no game address, and backup/identity unverified. It is a captured snapshot refreshed by a private operator script, so it reads stale after 60 seconds; it is not a live feed or platform provisioning.

**Nobody can play yet.** Game ports are loopback-only and unreachable externally (TCP checked from outside). Remaining owner inputs: actual Xbox gamertags, exact iPad client version, and explicit approval to expose game ports, because the recorded operator approval says `public_game_ports: false`. Publishing also requires replacing the loopback `advertise-addresses` value and restarting this instance. Actual Bedrock admission/denial, UDP session behaviour, new-world backup and isolated restore remain unverified. See [P4 handoff section](handoffs/F25-bedrock-vps.md).

## CL-F25-03/K2 — independent review decisions, 2026-11-07

Added SQL 0027/Drizzle/contracts and private `DeploymentAdmissions` decisions. A different current adult approves or rejects the exact `review_hash`; approval also needs the original requester's sealed authority, an unchanged canonical plan and matching stop state. Rejection and revocation need one adult with `approval:decide` and stay available during a stop. One immutable decision per review with audit and reference-only outbox; `currentApproval` revalidates both adults before use and returns evidence only. Nothing is enabled: qualification stays `unverified`, `DeploymentJobs` still denies without a real qualifier, and no HTTP/SDK/UI route exists. See [ADR 0032](../architecture/decisions/0032-independent-deployment-decisions.md) and [handoff](handoffs/F25-independent-decisions.md).

The qualifier adapter is parked: it needs a job-aware variant and a two-principal remote proof, and would only deny until real evidence sources exist. Delivery priorities rank backups above provisioning, so next local work is CL-F2-03 (see handoff). Chapter 04 and production remain gated.

## CL-F2-03 checkpoint A — backup schedule and retention logic, 2026-11-07

Added strict backup contracts and pure occurrence, reconciliation, retention and health functions, started ahead of CL-F2-02 with the justification in [ADR 0033](../architecture/decisions/0033-backup-schedule-semantics.md). One logical backup per policy and local date, DST-safe, one bounded catch-up after outages, and retention that never removes the last verified evidence and keeps everything when nothing is verified. **This takes no backups:** no SQL, API, UI, worker, archive or restore exists, and neither VPS world has a scheduled backup. Next: durable policy/occurrence records, then archive and manifest verification. See [handoff](handoffs/F2-backup-schedule.md).

## Operator checkpoint — CL-F25-03/P2, 2026-11-07

The owner confirmed iPad/Bedrock clients, authorized read-only VPS inspection, then requested continued work to stand up a Minecraft server through the platform and an email on completion. The owner explicitly accepted the Minecraft EULA and agreed to prioritize a separate playable operator instance followed by dashboard observation while platform automation remains incomplete. This authorizes the necessary separate-instance work; it does not authorize overwriting/deleting/restarting the existing family world or substituting fake platform approval/qualification. Chapter 04 remains outside this task.

Inspection found the existing Minecraft container stopped cleanly, online authentication enabled, allowlisting disabled/empty, Geyser/Floodgate present and no Minecraft backup in the inspected locations. Existing data has now been preserved in an encrypted off-host recovery archive with authenticated decryption, isolated byte restoration and unchanged before/after source manifests (217 files, 297,024,634 bytes). Game boot restoration, player admission/denial, effective firewall/edge reachability and scheduled backups remain unverified. Raw recovery material and host details are outside Git.

Crossplay operator preparation now uses all three pinned artifacts, loopback Java plus Bedrock TCP/UDP, builtin NetherNet signaling, disabled linking/metrics, enforced online allowlist and EULA false by default. The owner acceptance applies to this deployment, not future generated bundles. The actual installed node remains inventory-only; automated provisioning is not enabled. Next: owner completes the prepared sudo-only 8 GiB isolated filesystem setup, then verify mount/firewall, boot/test the new closed-allowlist instance, prove isolated recovery and connect real observation. Actual Xbox gamertags/client version and join trials remain pending. See [P2 handoff](handoffs/F25-bedrock-vps.md).

## CL-F25-03/P3 — native boot, recovery and real dashboard observation

Crossplay boot exposed Docker's default `noexec` tmpfs: Paper reported ready while Geyser's native WebRTC library could not load. Crossplay now explicitly permits native loading on its bounded 256 MiB `/tmp`; `nosuid`/`nodev`, non-root execution, read-only root and all resource limits remain. Java-only preparation retains its previous tmpfs settings. Real local ARM64 and emulated Linux AMD64 boots now start Paper and builtin Bedrock signaling; the typed Java status client reports zero players. An HTTP 404 at the signaling root proves only a listener, not an authenticated game session.

The encrypted VPS backup also passed authenticated decryption, exact pre-boot hash comparison and an isolated Linux AMD64 restored-world boot/status check. Only the private restoration copy's access/network/metrics settings were tightened; original world bytes were not changed by preparation. This narrows the recovery gap but does not prove player state/client access, scheduled retention or full family release. Full original source manifests still match after staging and recovery.

The local dashboard is running at loopback port 3001 using the existing prototype database/accounts. A separate real VPS observation environment was created through authenticated API routes. The existing stopped server is adopted read-only, shows observed offline, and retains explicit identity/recovery uncertainty. No synthetic server was promoted to real, no existing registration was removed and no game control was enabled. Browser verification and a private screenshot confirm the real record.

The new separate VPS bundle is transferred with exact artifact hashes and explicit owner EULA receipt, private game bindings and closed player access. Read-only preflight refuses execution because the bounded filesystem and privileged firewall capture are absent. The owner must complete the already-prepared sudo storage command; actual Xbox gamertags/version and authenticated iPad trials remain required. No new VPS game container has started and no completion email has been sent. Automatic CraftLayer provisioning remains unfinished; operator staging is not platform provisioning success.

## Historical authorized scope

The user’s “ok start building craftlayer!” after REC-01 authorizes F0 local implementation (now locally verified; review prepared). Contabo access, backup capture and production changes remain unauthorized. The user’s subsequent “go to the next steps” authorizes F1 local implementation. The user’s “continue” after the F1 review authorizes F2 local implementation and advancement from the F1 local preview. The user’s subsequent request to build VPS deployment/management authorizes local F2.5 and F3 capability development alongside F2. Release dependencies/security/recovery gates remain; no VPS access, enrollment, deployment or world writes are authorized. REC-01 documentation reconciliation is complete. The user's next-steps request after Chapter 02 still authorizes Chapter 03. Chapters 00–02 are accepted for advancement, not independent security certification. Chapter 04 requires authorization. Every coherent build step updates plans, commits/pushes origin main and verifies synchronization. Pre-existing unrelated modifications must be preserved and reported; do not manufacture a clean tree by committing or discarding them.

## Simulation runtime checkpoint

- Chapters 00–02 implemented/verified and accepted for advancement.
- Chapter 03: CL-03-01–07 locally verified (7/7); [review prepared](../reviews/03-fleet-engine.md), owner acceptance pending.
- Final runtime evidence: paired event/mission grants without nested identity leases, provider-budget denial before dispatch, 355 unit and 174 database tests, real disposable CLI/API/worker/SSE with restart, Redis loss, prepared crash, watchdog and conservative reconciliation. Workspace partition acknowledgement: 611 ms against the 20,000 ms simulation target. See [build log](build-log.md) for isolated-publication evidence.
- F2/F25/F3 local work remains authorized. Chapter 04 and production operations remain gated; simulation evidence does not qualify physical game actions.
- Preserve ignored credentials/volumes and the unrelated full-project review. The five former CL-03-07 runtime/test files are now deliberately completed/published in this checkpoint.
- Branch/remote: main → https://github.com/coldbathcode/craftlayer.git. No paid inference, public deployment, mail or Cloud implementation authorized.

## Unified management reconciliation checkpoint — REC-01

Documentation reconciliation delivered: [gap/reuse/conflict analysis](unified-reconciliation.md), [16-task F0–F3 track](minecraft-track.md), updated product/architecture/ADRs/backlog/roadmap, phase chapters, security/deployment and backup/rollback/acceptance procedures. This is a plan, not implemented Minecraft functionality. F1 observation preview is earliest dashboard; F2 verified access/backups is earliest family-ready management milestone; full lifecycle in F3 follows F2.5 provisioning. No models/bots required for F1/F2.

At REC-01 the first new management coding task ready **after F0 approval** was: CL-F0-01 local fixture-driven redacted read-only preflight. F0–F3 and Chapter 04 were then unimplemented/unapproved; current F0 implementation is recorded below. Exact production host state, Java/Bedrock compatibility, port isolation, backups and restoration are unverified. No VPS connection, deployment, container/world modification or destructive operation was performed.

Checks/publication evidence: see [REC-01 build-log entry](build-log.md) and [handoff](handoffs/REC-01-unified-reconciliation.md). Preserve all five pre-existing modified runtime/test files listed there. Main/remote equality can be verified independently of their intentionally dirty state; a clean whole working tree cannot be claimed.

## F0 implementation checkpoint — CL-F0-01 (historical)

Read-only local preflight implemented and verified with synthetic/recording fixtures: bounded no-shell local inspect/list/version/firewall reads, selected config fingerprints, explicit unknowns, redacted report and generic errors. No remote transport or mutable command capability. `pnpm check` passed 208 unit tests plus lint/boundaries/typecheck/docs; `sh -n scripts/preflight.sh` and `git diff --check` passed. [Operator runbook](../development/minecraft-preflight.md) records exact usage/limits.

Next within authorized F0: CL-F0-02 preservation manifest and disposable byte-recovery rehearsal, then F0 review. Existing Chapter 03 CL-03-07 is still open; its five entry-dirty files remain unchanged/excluded from this task commit. No production preflight, world/game/backup operation or network reachability/identity verification has run.

## Historical management checkpoint — F0 locally verified

CL-F0-01–02 complete in local scope. Final `pnpm check` passed lint/boundaries, strict source/test/web checks, 215 tests and docs validation; both shell syntax checks and whitespace checks passed. Read-only preflight plus stopped-source preservation manifests now exist; synthetic snapshot/isolated filesystem-copy recovery verifies original content and detects corruption/loss/rename/mode drift. Capture refuses running or changed bindings, unstable files, symlinks/hardlinks/special files and exceeded bounds. Reports never mark backup, game restore, family or production readiness verified. [F0 review](../reviews/F0-preflight.md), [runbook](../development/minecraft-preflight.md), [conditional remediation plan](../operations/minecraft-remediation.md) and [handoff](handoffs/F0-preflight.md) record evidence and limits.

Next management task: CL-F1-01 after **F1 authorization**; build registry/operation contracts/schema/permissions, private observation adapters and parent dashboard locally. No F1 implementation started. Separate Contabo read/backup/write approval remains required. Chapter 03 CL-03-07 and its five pre-existing modified files are still open/preserved, not completed by F0.

## F1 checkpoint — CL-F1-01

F1 authorized locally after F0 review. New strict contracts, scoped server/operation/outbox schema, permission seeds and management domain service implemented; no new HTTP routes/adapter/UI at this checkpoint. Registration is metadata-only with immutable target fingerprint, current guard, UUID replay/conflict and atomic audit/outbox. Viewer/Operator reads require explicit new scoped grants; children denied even with extra admin role. ADR 0017 records session-lock/FK and migration-upgrade decisions.

`pnpm check` passed 241 unit tests; `pnpm test:db` passed 95 integration cases including six new management cases and prior-tenant permission upgrade, plus repeat/rollback/checksum proofs. Database migrations ran only in disposable fixtures. Five pre-existing runtime/test files remain unchanged/excluded; Chapter 03 final review is still open. Next authorized task: CL-F1-02 protected read-only sources, observations, API/SDK. No Contabo/world/infrastructure operation performed.

## F1 checkpoint — CL-F1-02

Protected captured-inventory source and bounded literal-private-IP Java status adapter implemented; only fixed status handshake/request, no login/RCON/Docker/commands. Scoped REST/OpenAPI 3.1 and typed SDK expose target plans/adoption/status/players/activity, durable observations and unregister/reactivation metadata. Observations revalidate current authority and fence after I/O; expired attempts need explicit authorized refresh. Remote management fails closed pending private entry/MFA qualification. Optional Compose mounts only protected inventory into API; no actual main stack deployment or Contabo connection.

CL-F1-03 parent dashboard/browser review is next within authorized F1. Exact local check evidence is in the build log and [service runbook](../development/minecraft-management.md). Real identity/access/backup/world/remote/network gates remain unverified.

## Current management checkpoint — F1 local observation dashboard

CL-F1-01–03 implemented locally; [F1 review](../reviews/F1-control-plane.md) prepared for owner advancement. `/servers` reuses existing identity/account/RBAC/audit and typed API/SDK: approved-source plan/register, server/detail/player/activity views, provenance/freshness and explicit authentication/allowlist/network/backup gaps. Observe is bounded/read-only; unregister is registration metadata only, with exact-name UI confirmation. Children get no management UI; scoped viewers get reads without write controls. Polling reads stored metadata, and organization/session changes clear prior data. No provider/model is needed. Remote management remains blocked pending private entry/MFA qualification.

Final verification is recorded in [build log](build-log.md); local review/handoff distinguish synthetic browser/DB/source proof from unexecuted game/Contabo/network/restoration gates. No existing installation was migrated/restarted or deployed, no Minecraft world/container was touched. The five Chapter 03 runtime/test changes are CL-03-07 implementation, not unrelated edits (2026-11-02 review correction); they remain unchanged/excluded and CL-03-07 is still open.

Next management coding task **after F2 authorization**: CL-F2-01 pinned identity compatibility and safe enrollment, first on disposable approved fixtures. F2 is the earliest family-ready access/backup milestone; actual Java/Bedrock clients, unknown-player denial and isolated restore are required. F2.5 Docker enrollment/provisioning follows F2; F3 lifecycle follows that. No further phase or live-host action is authorized by this F1 checkpoint. [Handoff](handoffs/F1-control-plane.md).

## F2 in progress — CL-F2-01 checkpoint A

User’s “continue” authorizes local F2 and advancement from F1; no live-host authorization. Added strict identity/request contracts, exact Java UUID/Bedrock XUID mapping/continuity helpers and pinned **unqualified** artifact preparation. Fresh private temporary files only; no runtime/ports/worlds/EULA acceptance. Official candidate artifacts/hash/descriptor checks are separate from compatibility. [ADR 0018](../architecture/decisions/0018-game-identity-provenance.md) and [runbook](../development/minecraft-identities.md) document the boundary.

CL-F2-01 remains in progress. Next independent checkpoint B: scoped durable pending resolution requests/API; then authenticated bridge/explicit adult binding and required real client admission/denial/rename/spoof/link tests. Licensed test-client availability has been requested. No CL-F2-02 access mutation, backup, family release or production readiness is authorized by a fake-only pass. F2.5/F3 require later chapter authorization. Five unrelated entry-dirty files remain preserved.

## Current prototype checkpoint — F2 / CL-F2-01 B

User prioritised “something I can test and prototype asap”. A separate local prototype now runs at http://127.0.0.1:3001/servers with generated parent/viewer/child accounts, two explicitly simulated servers and real persistent pending identity requests/audit. [Prototype guide](../development/prototype.md) records start/refresh/stop, protected credentials and isolated volumes. Existing installation/Contabo/worlds remain untouched; no game server or paid provider is connected.

SQL 0017, canonical service/API/SDK and Players & access UI accept only scoped name-resolution requests, with UUID idempotency/current adult permission, immutable pending state and atomic operation/audit/reference-only outbox. They cannot promote verification or grant access. CL-F2-01 is still in progress: trusted authenticated bridge, explicit adult web-to-game binding and real Java/Bedrock compatibility evidence are next within authorized F2. CL-F2-02–04 and F2.5 are not completed by this prototype. Final exact checks/publication are in build log and [handoff](handoffs/F2-prototype.md). No next-chapter or production approval is inferred.

## VPS management development — CL-F25-01 checkpoint A

User requested additional capability usable for VPS deployment/management. Local F2.5/F3 development is authorized alongside F2; ADR 0019 retains F2/F2.5 release and production safety/recovery gates. No permission to connect/install/deploy on Contabo or alter existing worlds is inferred.

Implemented distinct project-bound node enrollment/credential/metadata-operation/outbox schema, current adult permissions and typed REST/SDK. A separate TLS 1.3 listener requires operator CA/client certificates, exact certificate fingerprint and Ed25519 proof; enrollments expire in five minutes, credentials in 24h, and rotation/revocation/replay checks apply per request. An outbound inventory-only agent uses fixed bounded Docker reads and private sequence journal. No physical command/provision/lifecycle/backup capability exists yet. [Node runbook](../development/minecraft-nodes.md) and ADR 0019 record limits; tests use local certificate fixtures and a separate disposable DB. Next checkpoint adds the Nodes dashboard and a real local-agent connection, then constrained provisioning plans/broker. F2 identity/access/recovery remains open and the five unrelated Chapter 03 edits stay preserved.

## VPS management development — CL-F25-01 checkpoint B

Hosts dashboard `/nodes`, optional loopback-only Compose gateway and actual local inventory agent now run in the separate prototype. Adult public-key/certificate approval, capacity/freshness, credential rotation and exact-name revocation reuse the canonical API; child/viewer denial and organization/session clearing remain enforced. Transient reconnect uses bounded backoff and retained fsynced sequence, while authentication/certificate failures stop. Explicit local prototype renewal revokes/replaces an expired identity with fresh credentials rather than extending trust. Game observations remain synthetic, and provisioning qualification remains false.

Checks and corrective findings are in build log; real local Engine reads and private gateway stop/start reconnection are separate from synthetic-capacity browser tests. No game container or world changed. CL-F25-01 remains open for signed physical commands/leases/fences; next authorized work is CL-F25-02 template plans and constrained broker. F2 identity/access/backup, real game restore, remote PKI/MFA and production gates remain open. See [handoff](handoffs/F25-hosts.md).

## VPS management development — CL-F25-02 checkpoint A

The Hosts dashboard now includes Family Survival deployment preview: select canonical Minecraft access scope, name and Java/Bedrock ports; inspect pinned candidate versions, declared memory/headroom, current host/report and occupied Docker bindings. New adult placement/provision permissions and strict API/SDK enforce tenant/project/child boundaries. Invalid/stale/disconnected/unbounded reports cannot become assumed capacity. Editing inputs clears the old result; calculated previews expire after 30s.

This is a usable planning flow, not server creation: dispatch is always unavailable, EULA remains false, and approved runtime image, actual identity/recovery, quotas, native ports/network, reservations and signed executor remain open. No resources are created/reserved, no worlds changed and no VPS contacted. Exact checks are in build log; [runbook](../development/minecraft-provisioning.md) and [handoff](handoffs/F25-plans.md) record the next task: signed node command journal/lease/fencing, then transactional reservations and constrained broker within existing local authorization. F2/F25 release and production gates remain intact.

Final publication/live check: remote main equals the published preview commit; task-owned changes are clean. Prototype :3001 is healthy with real capacity/planning. The older local :3000 app is unavailable because its original containers are already stopped; read-only inspection found exit times about eight hours earlier. It remains stopped and untouched. Preserved CL-03-07/review work still prevents a whole-tree clean claim.

## CL-F25-01 checkpoint C — local signed execution

User authorized continued local work through the plan with checkpoint commits/pushes. Added a private disabled-by-default execution library: strict signed reference-only jobs, fresh nonce-bound current permits, canonical target/policy/key/time checks, persistent intent/fences/credential floors/local stop and signed verified receipts. Unknown post-dispatch outcomes block conflicting work across restart/rotation; deadlines and clock rollback fail closed. Existing network protocol/agent remains inventory-only, with no new effect route.

Local deterministic/fault evidence includes a real child-process kill after dispatch intent; no Docker/game/world operation. ADR 0020/runbook record bounded journal limits, missing/corrupt-state refusal and unimplemented reconciliation/archival. Next authorized step is durable transactional reservations/current authority and the constrained broker. F2/F25 release, real identity/recovery and production access remain gated. Exact check results are in build log.

## CL-F25-02 checkpoint B — transactional reservations

Added additive SQL 0020/Drizzle and a private domain ledger for current adult same-project node/world placement. Qualified admission is outside SQL, then current actor/node/policy/capacity/conflicts are rechecked under short scoped transactions. Fixed CPU/RAM/disk sums and unique TCP/UDP port claims prevent controller overbooking. Metadata-only holds expire after 60s; dispatched or uncertain allocations retain capacity/ports and cannot ordinary-release. Operations/audit/reference-only outbox commit atomically with current idempotency/version checks; shared stops are honored.

The private production admission/approval adapter and public dispatch route remain absent; default admission is unavailable. DB concurrency/fault evidence is separate from real quota/Minecraft/restore qualification. ADR 0021/runbook record rollback and remaining retention/reconciliation work. Next authorized step: constrained broker, exact ownership policy and disposable Docker effects under signed local execution. Exact checks are in build log; production/world access remains gated.

## CL-F25-02 checkpoint C — fixed Engine policy

Added a private trusted-manifest compiler and bounded Unix Engine 1.50 methods with fixed pinned image/non-root/read-only/capability/private-network/resource settings. JSON/caller Docker options cannot mint a plan; lifecycle validates exact identity/labels/nonce, image/config/command/environment, mounts, limits and no public port bindings. Creation rejects preexisting resources. Every write requires its guard; unknown writes never retry. Removal preserves volumes, refuses running/unowned containers/attached networks, and has no prune/kill/volume-delete API. Shutdown uses SIGTERM without forced escalation.

Fourteen recording-engine cases add policy/protocol evidence. No real Docker or game effect at this checkpoint. Persistent Minecraft quota verifier is absent and fails closed; agent/gateway remain inventory-only. Next authorized checkpoint is the durable operation-owned runner/retained-world rollback, then a real disposable non-Minecraft Engine test. ADR 0022/runbook preserve full F2/F25/production gates. Exact checks are in build log.

## CL-F25-02 checkpoint D — durable broker ownership

A separate private broker now journals immutable manifest/world/nonce, fences, native intents and returned Docker IDs before further effects. Provision creates stopped resources and verifies closed/private settings. Lifecycle uses exact journal-owned resources; reconnect does not start anything, and restart of a manually stopped server is a verified no-dispatch. Known acknowledged provision resources can be compensated without deleting worlds/backups or releasing allocated storage/ports. Compensation is signed as rolled back, never provisioning success.

Fifteen recording-engine and thirteen runner cases include an actual child-process kill after a recording Engine create acknowledgement; unknown intent remains blocked through lock review/reopen/rotation without adoption or retry. No real Docker/game/world effect or production qualification yet. Agent/gateway stay inventory-only; current approval/authority transport, persistent quota, controller jobs/reconciliation/archival and F2 recovery remain open. Next authorized checkpoint: real disposable non-Minecraft Engine lifecycle/rollback. Exact checks are in build log; ADR 0023 records limits.

## CL-F25-02 checkpoint E — real disposable Docker

`pnpm test:node:broker` now exercises the private signed executor/broker on actual local Engine 1.50 with the existing pinned Redis image. Verified stopped creation/restricted configuration, signed replay/revocation, start/PING, 1 MiB scratch tmpfs bound, restart, manual stop across reopen, explicit start/stop and exact retained-storage runtime rollback. A matching-name sentinel is preserved; real known-resource compensation returns rolled back, and an injected lost native network acknowledgement remains unresolved across reopen without retry/adoption/rollback. Separate harness ownership proves and disposes only its temporary exact IDs, with no volume/image deletion or prune. Existing container running states and volumes remain unchanged.

This is non-Minecraft scratch-only evidence with explicit fake local authority/approval, not persistent world quota, production permission or family readiness. No EULA/game/world/Contabo change. Agent/gateway/dashboard remain inventory/planning-only. Next authorized checkpoint: durable controller jobs/current authority integration, with real storage/identity/backup/restore/release gates retained. Exact checks and corrections are in build log.

## CL-F25-03 checkpoint A — durable deployment intake

Added SQL 0021/Drizzle/contracts and private reservation-domain intake/read methods. Current adult dual scope and original actor/session bind exact allocated reservation/version and dispatch operation, active unchanged node/key and shared stop. One immutable pending-qualification, execution-disabled operation/audit/reference-only outbox commits atomically; concurrent replay returns one ID and revalidates current state/authority. SQL locks the parent and enforces dispatch-kind/actor/session/composite-tenant bindings plus immutable disabled state/forced RLS. Client qualification/image/command/enabled assertions are rejected.

Nine new DB cases and two contract cases prove metadata behavior; admission used to allocate test reservations remains fake. No public intake route, worker claim/lease/fence/signer/receipt settlement, live command transport or production qualification is supplied. Existing allocations remain retained. Next authorized local task: durable physical controller jobs and fresh current-authority permits, then qualified storage/game readiness/recovery. [Progress review](../reviews/F25-secure-nodes.md) and [intake runbook](../development/deployment-intents.md) record open gates. Exact checks/corrections are in build log; no VPS/world/EULA action.

## CL-F25-03 checkpoint B — durable signed controller

Added SQL 0022/Drizzle/contracts and private first-provision controller. Current original adult/session and canonical dual scopes, exact allocated intake/node/key/policy, shared stop epochs and fresh private qualification bind one durable signed command with at most 30s lease, first attempt/fence and atomic audit/reference-only outbox. Batch identity grant validation uses one bounded transaction; no transaction spans qualification I/O. Default production qualifier is unavailable.

Node-signed certificate-bound fetch/permit requests have one-use IDs, exact command binding and a bounded replay journal; each at-most-5s permit rechecks current authority/approval/qualification/stop. Signed receipts settle idempotently; expired/unknown work retains allocation/ports and cannot retry/take over. Late evidence never clears prior uncertainty. Eighteen new real DB cases plus two contract cases add local evidence; no network/Docker/Minecraft effect from this checkpoint. Installed gateway stays runtime-only/inventory-only; no API/web control key, gateway identity-secret mount or public effect route is added. Next authorized work: pinned outbound command transport and an actual disposable end-to-end composition, then remote-authority/real storage/approval/recovery gates. Exact checks are in build log; ADR 0024/runbook record limits.

## CL-F25-03 checkpoint C — outbound end-to-end composition

Added an explicit-policy outbound command transport with fixed bounded pinned mTLS requests, exact signed command/permit scope/hash/nonce checks and scoped receipt acknowledgements. No automatic command retries. Optional private gateway controller injection supplies strict exchange/receipt routes authenticated with actual peer certificates; installed inventory entrypoints do not enable those routes or mutable node work.

A new real integration journey combines disposable PostgreSQL, loopback TLS 1.3/temporary PKI, controller grants/leases, fresh permits, private node journals, fixed broker and actual Docker creation/inspection of one stopped scratch-only Redis fixture. Missing/wrong client certificates, wrong pin, replay, receipt settlement/ack replay, retained allocation and exact fixture cleanup pass. Two unit cases cover explicit enable/key/private-address/scope/action refusal. Qualification/independent approval remain explicit fakes; this is no Minecraft/EULA/world/host recovery proof. Installed gateway/API key isolation remains unchanged. Next authorized work: remote current-authority adapter, qualified approval/storage/world evidence and deployment wiring. Exact commands are in build log.

## CL-F25-03 checkpoint D — remote current authority

Added optional private identity-authority listener and remote gateway authorizer with separate signing purposes/keys, exact certificate/control/grant/nonce binding, bounded TLS requests and at-most-2s current proofs. Identity checks original sealed dual grants/current actor/session/membership/permissions without the control private key; gateway current checks require no identity service/DB/CSRF secret. Freshness is rechecked around controller SQL and bounds permits; stop is rechecked after awaited writes before signing. API nonce retention is a bounded read cache, separate from durable physical replay/fences. No fallback or auto retry.

The real disposable DB/TLS/Redis journey now uses the no-identity gateway plus remote proof service. Wrong/missing certificates, pins/signing keys, forged/mismatched/expired/replayed requests, cookies and role removal deny. An extra DB case proves expired-proof mutation rollback; three unit cases add strict-purpose/private-address/separate-signing-key evidence. Test issuer still admits first jobs in process and qualification/approval remains fake. Installed entrypoints/configuration remain unchanged. Next authorized task: API-only sealed-authority admission with separate gateway issuance, then qualified approval/storage/world readiness/recovery and production review. Exact checks are in build log; ADR 0025 records the 2s revocation window and remaining isolation limits.

## CL-F25-03 checkpoint E — split authority admission

Added SQL 0023/Drizzle/contracts and key-free human DeploymentAdmissions. Original current adult/session, dual canonical scopes, allocated intent/node/key and stop snapshot bind one private immutable sealed-grant authority with at-most-120s expiry, audit and reference-only outbox. Projections expose no grant/signature; metadata replay does not remint grants. Expired/stale authority cannot be extended, and allocations remain retained. Gateway issueAdmission loads this reference and signs only after fresh delegated identity/qualification/stop checks; SQL links the exact original grants and caps command lease to authority expiry. Legacy private prepare remains compatible and unexposed.

The real DB/remote-authority/TLS/Redis journey now begins with a human admission requiring no control key and a gateway issuer with no identity service. Five additional DB cases and two contract cases cover concurrency/reopen/current roles/session/tenant/stop/expiry/default denial, retained allocations, RLS/immutable/FK/sealed-scope/job-link protection and no secret projection. No HTTP, worker/polling or entrypoint activation yet; qualification/approval remains fake. Next authorized work: canonical HTTP/SDK metadata and background dispatch/polling, then real approval/storage/game/recovery gates. Exact checks are in build log.


## CL-F25-03 checkpoint F — local HTTP/SDK metadata

Completed the pre-existing unfinished key-free HTTP/SDK admission wiring. Strict local POST admission returns a durable metadata-only operation; safe admission/job GETs and generic operation lookup enforce current adult dual scopes. Origin/CSRF, UUID organization/idempotency headers, strict client inputs, non-cacheable secret-free projections and remote-entry blocking apply. API readiness checks authority schema; node/gateway command routes stay uninstalled. No new migration, background dispatch, physical provision route, wizard or production qualification.

Verification and publication are recorded in the latest [build-log entry](build-log.md) and [handoff](handoffs/F25-http-metadata.md). Next authorized task: gateway-side durable outbox dispatch/polling and expiry handling while retaining key isolation and conservative uncertainty; then independent approval and real storage/game/identity/backup/restore gates. F2/F25 release criteria remain incomplete. No VPS/EULA/world/paid inference action. Pre-existing CL-03-07 and full-project-review edits remain preserved/excluded; whole-tree cleanliness cannot be claimed.

## CL-F25-03 checkpoint G — bounded background dispatch and expiry

Added private sequential dispatcher from immutable scoped PostgreSQL authority outbox, bounded eight-item pages/cursor fairness, current sealed-authority issuance and denial-only expiry with retained allocations. Reopen/duplicate scans rely on unique job links and cannot renew/retry physical commands. Expiry verifies controller signatures and can conservatively deny overdue work after actor revocation; late evidence cannot clear uncertainty. No new schema or installed main/Compose activation. Real scratch DB/TLS/Redis composition now starts with the dispatcher; exact checks/publication are in build log.

Next authorized local task: signed node polling/discovery of exact issued job references, then private composition/credential lifecycle and real approval/storage/game/recovery qualification. F2/F25 production and family gates remain open; no VPS/game/world/EULA action. Preserved runtime/review edits remain excluded.

## CL-F25-03 checkpoint H — signed node discovery

Added optional fixed signed/pinned-mTLS polling for at most one exact issued job reference, with current node/key/scope, policy/heartbeat/stop checks and bounded nonce retention. Node validates controller signature/request digest/scope/lifetime. Discovery cannot issue/renew/dispatch work or bypass fresh original human authority at fetch/permit. Native scratch journey now discovers its job outbound; exact checks are in build log. Installed inventory main/Compose remains unchanged.

Next local checkpoint: bounded node orchestration with durable receipt replay and no blind retry of uncertain effects, then private installed composition and independent approval/real storage/game/recovery sources. Production/family gates remain; no VPS/game/world/EULA action.

## CL-F25-03 checkpoint I — journal-aware node execution and receipt delivery

Added private sequential node runner, bounded durable receipt drain/acknowledgement before discovery and exact command execution. Lost receipt acknowledgement/reopen replays metadata only, including after expiry/requester revocation. Local stop and unresolved intent remain blocking; receipt upload cannot clear uncertainty. Strict local journal v2 preserves/upgrades v1 signed evidence, resources/fences/stops/version floors; older readers require a forward fix, never journal reset. Existing native scratch journey now drops settlement acknowledgement, reopens the executor and drains without recreating resources. Exact checks/publication are in build log.

Next local work: private installed composition/credential recovery and real independent approval/storage/game identity/backup/restore sources; applicable maintenance/review findings remain. No production/family readiness, installed mutable main/Compose, VPS/EULA/world action or Chapter 04 advancement is implied.

## REV-04 checkpoint — truthful observation freshness

Removed the misleading capture-time-updated notice. Observe now reads operation/current server projection under existing authority and reports unchanged source time, current fresh/stale/unavailable status and actual captured timestamp. A successful read does not fabricate freshness; failed/revoked readback cannot announce success. Existing generation guards remain. Production-image browser regression covers fixed stale capture then fresh capture; exact evidence/publication is in build log. Historical operation projections remain unchanged; this is current authorized readback, not a versioned observation-history feature.

Next independent maintenance: REV-07 permission registry typing/migration parity. F2/F25 private composition/real approval/identity/storage/backup/restore and production gates remain open; no live host/game/world action.

## REV-07 checkpoint — typed permissions and migration parity

Canonical organization permissions now constrain built-in role/delegation literals at compile time. A real DB regression compares exact migrated permission IDs and built-in role pairs with TypeScript, including the prior-schema-upgraded management fixture. No permission/default role/child policy or historical migration changed. Exact checks/publication are in build log. This detects drift; the separate child own/preset-mission and other security findings remain open.

Next independent maintenance: REV-03 reclaimable rolling management-operation admission limits without deleting audit/history. F2/F25 real client/approval/storage/game/recovery and private installed composition remain incomplete; production/VPS/world operations stay gated.

## REV-03 checkpoint A — rolling operation admission

Replaced lifetime 10,000 management-operation lockout with a per-environment rolling 24-hour budget, preserving the 12/account/environment/minute limit, current scope/barrier/replay/fence semantics and compatible MANAGEMENT_LIMIT/429. Minute/day messages explain retry. All operation/audit/outbox history stays retained; aging does not settle interrupted work or release infrastructure. Real DB regression seeds old/full-window metadata and proves admission/refusal/replay/expiry/history preservation. Exact checks/publication are in build log and ADR 0028.

REV-03 remains open for enrollment limits/deduplication and audited retention/archival. Next local checkpoint: reclaim expired pending-enrollment capacity without granting identity/access or deleting history. F2/F25 real identity/approval/storage/game/backup/restore/private composition and production gates remain; no live host/world action.

## REV-03 checkpoint B — expired enrollment capacity and lookup indexes

Pending-enrollment admission now counts only unexpired requests against the 200/server budget, preserving current-authority UUID replay, immutable expired history, operation/audit/outbox and false identity/access semantics. ENROLLMENT_LIMIT/429 explains expiry retry. SQL 0024/Drizzle adds scoped range indexes for rolling operation and active enrollment budgets; disposable migration upgrade fixtures include them. Exact checks/publication are in build log and ADR 0028.

REV-03 remains open for semantic deduplication and audited retention/archival. Original runtime CL-03-07 qualification/publication also remains open; it can continue independently of real game-client/host gates. F2/F25 verified identity/access/backups/qualified private composition and production remain gated. No VPS/EULA/game/world action.

## CL-03-07 — simulation runtime fault qualification, 2026-11-03

Completed the authorized runtime implementation previously preserved at entry. Dedicated event-read and mission-read authority now revalidate together without nested identity-pool leases; provider-budget denial is projected accurately. Added 12 concurrent event-page reads, permission revocation, zero-dispatch budget rejection, 100-claim stop race and independent approval rejection evidence. Local-only disposable stack proves parallel CLI/API/SSE execution, persistent stop/API restart, real Redis loss/reconnect, prepared worker crash, partition watchdog and conservative reconciliation; workspace stop acknowledgement was 611 ms against 20,000 ms simulation target. No game/model/catalog calls.

`pnpm check` PASS/0 (355 unit tests); `pnpm test:db` PASS/0 (174 integration tests plus migration proofs); `pnpm test:runtime-stack` PASS/0. Final isolated-publication verification is in the [build log](build-log.md) and [chapter review](../reviews/03-fleet-engine.md). Chapter 03 tasks are locally verified, owner acceptance pending. Chapter 04 remains gated. F2/F25/F3 local work can continue independently; real identity/approval/storage/game/backups/restore/private composition and production gates remain. Unrelated full-project review work remains preserved.

## REV-03 checkpoint C — pending-name deduplication, 2026-11-03

Concurrent new-key submissions for the same server/edition/schema-parsed name now allow one active pending request. Others receive `ENROLLMENT_PENDING`/409 without another operation, audit/outbox entry, source read or quota consumption. Original-key replay stays current-authority checked and does not renew expiry; after expiry a new key can save a fresh unverified request while retaining history. Exact parsed names do not establish account equivalence. Tests/evidence are in the build log and [handoff](handoffs/REV-03-enrollment-deduplication.md).

Next local metadata checkpoint: chronological stable pending-request pagination. Audited retention/archival and real identity/access/approval/storage/game/backup/restore/private installed composition remain open. Chapter 03 is verified with owner review pending; Chapter 04 and production remain gated.

## REV-06 — stable newest-first enrollment history, 2026-11-03

Enrollment history now orders by creation time/UUID descending. Existing UUID cursors resolve to an immutable same-server tuple in PostgreSQL, preserving exact timestamp precision and stable older-page traversal after newer arrivals. SQL 0025/Drizzle adds the scoped history index; all history/grants/RLS and false identity/access remain. Restart pagination after upgrading from UUID-only ordering. Exact evidence is in build log and [handoff](handoffs/REV-06-enrollment-history.md).

Local node composition remains the next F25 integration area; it must fail closed without actual approval/storage/game/identity/recovery qualification. Withdrawal, audited archival and real family release remain unfinished. No Chapter 04 or production operation is authorized.

## REV-09 — dashboard browser CI and explicit suite selection, 2026-11-03

The main/PR workflow now includes a separate management-browser job running the existing isolated production-image dashboard journey, with pinned actions/read-only token/15-minute bound and distinct seven-day failure artifacts. Playwright explicitly selects foundation/identity/management specs; absent dashboard fixture configuration fails rather than silently skipping. Exact checks and any hosted outcome are recorded in build log and [handoff](handoffs/REV-09-dashboard-ci.md). Branch protection is not changed or asserted.

Continue private node composition only with fail-closed approval/storage/game/identity/recovery gates. Real family/production readiness, audited retention, remote trusted entry and Chapter 04 remain open/gated. Pre-existing review prose remains preserved and excluded from task publication.

## Publication and installed-node clarification, 2026-11-03

Runtime checkpoint `1dc4668` has a successful hosted CI run. The REV-09 push first hit a stale Git credential rejection, then succeeded through the already-connected GitHub CLI without changing stored credentials; actual main equality was verified. Its hosted run was pending at the check, not passed. Build log records exact results.

Installed node/gateway entrypoints remain inventory-only; private authorizer/broker/dispatcher/poll/receipt libraries are fixture-verified through CL-F25-03/I. Corrected stale F25/runbook summaries to reflect both facts. Next development should establish durable independent approval/qualification records and fail-closed private composition before any actual approval/storage/game/identity/recovery-qualified effects. F2/F25/F3 local work remains authorized; Chapter 04 and production remain gated.

## REV-09 clean-checkout setup correction, 2026-11-03

The first hosted management-browser job failed before browser startup: fixture imports expected compiled workspace contracts absent in the independent job. Local tests had reused outputs. The wrapper now explicitly builds server exports and only tears down Compose after configured startup was attempted; early failures keep their original error while temporary fixtures are removed. Fresh-worktree browser and injected setup-fault evidence is recorded in build log. This corrects setup without weakening the test or skipping coverage. New hosted outcome must be verified separately.

## CL-F25-03/J — durable deployment review requests, 2026-11-04

The latest baseline `d108347` passed both hosted foundation and management-browser jobs (run 41639216188). Local provisioning work now adds immutable review requests bound to exact allocated intent/reservation/resources/plan/node/credential/original session/stop state. Strict input accepts only intent ID; atomic SQL 0026 request/audit/reference-only outbox records remain awaiting-review, unverified and execution-disabled. Replay does not renew bounded expiry; current scope/stop/credential and retrospective-command checks apply. Exact final verification/publication is in build log and [handoff](handoffs/F25-review-requests.md).

Next: independent adult approve/reject/revoke decisions with current original/reviewer authority and exact review binding. Initial reservation approval, actual storage/game/identity/backup/restore qualification and installed execution remain separate gates; no production or Chapter 04 action.

## CL-F25-03/K1 — independent adult authority prerequisite

Completed the pre-existing unfinished auth change as task-owned work: private two-adult grant validation in one identity transaction, stable lock ordering, current tenant/session/membership/resource/permission checks and final all-principal expiry/clock rollback denial. Single-principal read behavior remains compatible; children cannot participate in the independent pair. Tests include twelve concurrent reversed pairs and real PostgreSQL lock waits. Exact final check results are in the build log.

This is the prerequisite for durable independent decisions, not a saved approval or deployed feature. Next authorized local checkpoint: exact-review decisions, rejection/revocation and later current-original/reviewer revalidation; actual host/game/identity/recovery qualification and production remain gated. The unrelated staged full-project review/shared review hunks remain preserved. See [handoff](handoffs/F25-independent-authority.md).

## Immediate priority — playable VPS test, CL-F25-03/P1

The user explicitly prioritizes a playable/deployable Minecraft server on their VPS over further general platform work. Next outcome: a separate operator-managed test world, verified game access/recovery, then CraftLayer observation/management. Prepared `minecraft:playtest:prepare` using the existing pinned Paper/Java candidate, separate non-root Compose project/data, loopback game port, enforced online allowlist, disabled admin listeners, bounded compute/tmp/logs and EULA false. Real artifact integrity and Compose validation are recorded in the build log; these are not a game boot or deployment. See [ADR 0031](../architecture/decisions/0031-operator-playtest-first.md) and [playtest guide](../development/minecraft-playtest.md).

VPS SSH target/account, client/player identity and EULA acknowledgement are requested and pending. No VPS access or host writes occurred. Next: inspect the confirmed target read-only, prepare the exact separate-world/storage/quota/backup/rollback plan, obtain required approval, then boot and verify actual allowed/denied joins and isolated recovery. The local Java default is provisional pending client choice; Bedrock is not yet supported by this bundle. Existing worlds, platform approval/node safety gates, family release criteria and Chapter 04 boundary remain intact. Durable platform approval decisions remain on the backlog, no longer the immediate owner-playtest prerequisite.

## REV-06 — server page order and request withdrawal (issue #6), 2026-12-09

Still present on `main` at `31d1aec`: the server list was paged `order by id` over random UUIDs, and a pending identity request could not be withdrawn (history ordering and duplicate refusal were already done). The server list now pages by `(created_at,id)` with the existing UUID cursor. A `player:enroll` holder can withdraw a pending, unexpired request as a durable, idempotent management operation (`Idempotency-Key` required); SQL 0043 records it in a new append-only table so enrollment rows stay immutable, history shows `withdrawn`, and the name and budget slot are freed. Audit event `server.identity_enrollment_withdrawn`. Dashboard shows a Withdraw button. Restart server pagination after upgrade. Results are in the pull request. No identity verification, access or production change.

## REV-08 — single authorization source and plan drift check (issue #8), 2026-12-09

Still present on `main` at `c46ce9e`: README, the documentation map, roadmap, backlog and Minecraft track each restated authorization written at different times (CL-03-07 as the next authorized task, F2 "after explicit authorization", Chapter 03 review "pending" after G0 accepted it), CL-04-01–07 were "Not started" while master plan steps G1–G10 that carry them are built or in progress, and REV-03/04/06/09 were "Planned" after their checkpoints below. The status board now has an "Authorization and next step" section as the only current statement; those documents link to it, and their stale task and review rows were corrected, with merged pull requests #10–#13 recorded. `scripts/check-plan-drift.mjs`, run by `pnpm docs:check`, rejects a missing board link, a present-tense authorization statement outside sections headed "historical", and a backlog or track row left "Not started"/"Planned" for a task named in a heading here or carried by a board step marked In progress, Built or Done. Against unmodified `main` it reports 24 errors; after the change it passes. Documentation and checks only; no application or production change. Review round 1 (2026-12-09): the check now also reads the master plan's relationship table (step ranges such as A2–A3, milestone letters such as D, task ranges such as CL-F25-03 to CL-F25-05), parses table rows with any valid spacing, fails closed on a required table or row it cannot read, and allows negated restrictions such as "Chapter 05 is not authorized". That surfaced CL-F2-04 and CL-F25-05, now marked as carried by milestones D and E.
