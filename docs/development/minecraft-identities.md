# Minecraft identity development and qualification

Status: authorized F2 local work in progress, CL-F2-01 checkpoints A–B. No authenticated game bridge, verified enrollment, allowlist mutation or family readiness is delivered by this checkpoint. [ADR 0018](../architecture/decisions/0018-game-identity-provenance.md) defines the provenance boundary; [F2 chapter](../chapters/F2-family-access.md) keeps real MC-03 evidence mandatory.

## Pinned candidate, not an upgrade plan

`infra/minecraft/identity-candidate.lock.json` records Paper 26.3 build 237 (stable channel), Geyser 2.12.1 build 1281 and Floodgate 2.2.5 build 141, official artifact checksums/URLs, source commits, Java 25 image manifest digest and source-declared Bedrock versions. Geyser’s pinned dependency catalog targets Java protocol 26.3; its pinned protocol source lists Bedrock 26.40–26.45, 26.50–26.52 and 26.60 individually. These source declarations guide test selection; no real client has been tested. JAR descriptors report Geyser/Floodgate snapshot builds. They need compatibility/security review, not automatic approval.

This candidate is for new disposable fixtures only. It does not describe Contabo’s actual versions and must never trigger a live upgrade, player-data migration or global/local linking change. The Java image digest was researched, not pulled/executed by this checkpoint. No claim of signed upstream artifact authenticity or vulnerability clearance is made from a matching checksum.

## Prepare artifact evidence safely

```bash
pnpm minecraft:identity:prepare
pnpm minecraft:identity:verify /absolute/private/task-created-directory
```

Preparation uses internet only to fetch the three exact pinned official artifact URLs; routine tests inject synthetic bytes. It creates a new random mode-0700 temporary directory and owner-only files, never accepts an existing output/world directory, never deletes/replaces a source, and has no shell/Docker/Java/start command. Downloads are capped at 128 MiB each and 60 seconds, redirects rejected, SHA-256 verified; files retain `.part` suffixes and remain non-runnable. Interrupted/unverified partials remain in the task-created directory for operator review. Successful CLI output identifies that directory and operation/profile hashes; do not commit the binaries.

The fixture contains `eula=false`, empty `whitelist.json`/`ops.json`, online mode, enforced allowlist, RCON/query disabled and loopback server IP. Verify checks exact safety files, file ownership/modes/types, artifact hashes, root/plugins directory boundaries and matching profile marker. It refuses changed EULA/auth/allowlist, symlinks, corrupt artifacts or profile drift. It reports artifact integrity only, with identity compatibility false. It is no backup tool, runtime launcher or sandbox against a compromised host administrator.

Before booting a future disposable test instance, obtain the adult’s EULA acknowledgement and approved client availability, review the pinned Geyser/Floodgate configuration and private network/bridge setup, and keep all files in the disposable project. Do not rename/start these artifacts against an existing world. No launcher, EULA-accepting workflow or public port is supplied here.

## Identity semantics

`normalizeAuthenticatedIdentity` is a pure helper for the future authenticated bridge: it checks typed issuer/edition/UUID/XUID/link mapping only. Supplying a matching object does not authenticate a player. Java online profile UUIDs and unsigned Bedrock XUIDs remain separate subjects; names are private display metadata. Linked Bedrock evidence must preserve the XUID and effective Java UUID; a shared game UUID never grants another account’s access. Link/unlink changes return review-required rather than silently changing permissions or worlds. Public/name-only resolution remains pending, not authenticated provenance or ownership.

The browser enrollment schema accepts edition and requested display name only. It rejects caller UUID/XUID, verification, credentials, paths, commands or web-user assertions. F2 checkpoint B persists those pending requests under current adult scope and never turns them into access. Explicit adult web-to-game assignment, target/issuer/profile-bound authenticated receipts and replay/revocation protection remain required.

## Required qualification record

Use approved licensed clients/accounts, never passwords/tokens in Git or chat. Record exact Java/Bedrock client builds, server/plugin/JRE hashes, trusted bridge build/config and test date. Collect sanitized evidence/hash summaries outside Git. Verify every item; leave unexecuted cases open:

| Case | Required result |
| --- | --- |
| Unknown authenticated Java and Bedrock | Join rejected with allowlist continuously enabled; pre-login authentication provenance captured without world admission |
| Approved identity | Exact immutable identity admitted; observed UUID/XUID/issuer and explicit adult binding agree |
| Spoof/offline/malformed credentials | Denied; supplied names/UUIDs never create verified identities |
| First-time resolution | Pending until trusted evidence; no whitelist-off or auth-off enrollment window |
| Rename | Stable authenticated subject and grants; display name changes do not reassign ownership |
| Bedrock link/unlink/relink | Mapping drift requires adult review; no automatic account merge, inventory/world migration or access inheritance |
| Revocation/expiry/restart | Denial/readback demonstrated later in CL-F2-02, including reconnect and lost acknowledgements |
| Missing/outdated bridge/profile | Unsupported/pending, never verified or ready |

Real-client admission/denial tests and effective bridge event timing are still unexecuted. Snapshot descriptors/protocol source and deterministic fixtures cannot close MC-03. No live/Contabo, backup/restore, family-ready or production claim follows.


## Implemented pending enrollment API and UI

Adult `player:enroll` can POST `/api/v1/servers/{id}/identity-enrollments` with edition/requested_name and UUID Idempotency-Key. `player:read` can GET the same route with an optional scoped UUID cursor (50-row pages). New default write permission belongs only to Org Admin; child ceiling denies it even with added roles. Current canonical server/environment/membership is checked; actor/session comes from the guard. Requests cannot assert UUID/XUID, provenance, web-user binding or access. No verification/promotion endpoint exists.

A 202 response carries operation/enrollment/server IDs. Operation success means the pending request was saved, not that identity verification or access succeeded. Immutable SQL rows permit only `pending`, expire after 24 hours and are projected with `identity_verified:false`, `access_granted:false` and explicit bridge-unavailable reason. Fresh/replayed requests require current permission; different bodies/servers conflict on reused keys. Server registration/world/observation stays unchanged. Operation, request, audit and reference-only outbox commit atomically; no consumer dispatches a game action.

Migration 0017 is additive and upgrades existing built-in admin roles using a transaction-local migration policy removed before commit. Forced RLS, tenant server/operation/membership FKs and no runtime UPDATE/DELETE prevent promotion/rebinding through the app role. Limits: 200 unexpired pending requests/server, existing twelve actor/environment operations/minute and 10,000 operations/environment per rolling 24 hours. Retention/pruning, authenticated bridge, explicit adult game-account binding and real compatibility remain unfinished.

The dashboard shows Players & access, role-controlled Java/Bedrock name requests, pending/expired rows and scoped activity. [Runnable prototype](prototype.md) seeds only synthetic servers and separate ordinary test accounts so the flow can be exercised before game connectivity exists.


REV-03/B changes the enrollment budget from lifetime history to unexpired pending requests only. Expired immutable records remain visible and retained, current-authority UUID replay consumes no new slot, and active-budget refusal keeps ENROLLMENT_LIMIT/429 with expiry retry guidance. This does not verify names or grant game access. SQL 0024/Drizzle adds scoped time-window indexes for operation and enrollment admission; grants/RLS/history are unchanged. Audited retention/archival and semantic deduplication remain open.

REV-03/C: another key for the same server/edition/schema-parsed name returns `ENROLLMENT_PENDING`/409 while a request is active, before consuming quota or creating history. Original-key replay remains valid under current permission and never renews expiry; a new request is possible after expiry. Matching is exact after existing trimming, not authenticated identity normalization; case variants and different editions remain unverified distinct requests. Conflict responses do not expose another actor or receipt. Existing SQL 0024 index and scoped transaction locks support concurrent duplicate denial. Audited archival, chronological pagination and real account verification remain open.

REV-06: history now lists newest requests first by creation time and UUID tie-break. The existing UUID cursor is checked against the same server and resolved to its exact stored timestamp in PostgreSQL; missing/foreign anchors deny. Newer arrivals appear on a fresh first page without shifting older-page traversal. Restart from page one after upgrade/rollback because earlier versions ordered by UUID alone. SQL 0025 adds the scoped history index; no deletion or verification occurs. See [ADR 0029](../architecture/decisions/0029-enrollment-history-pagination.md).

RV-06 (issue #6): a holder of `player:enroll` can withdraw a pending, unexpired request (`POST /api/v1/servers/{id}/identity-enrollments/{enrollment_id}/withdraw` with an `Idempotency-Key`, or the dashboard's Withdraw button). Each withdrawal is its own `identity_withdraw` management operation: a retry with the same key returns the original receipt and operation ID, reusing a key for another request is `IDEMPOTENCY_CONFLICT`, and any adult holding the grant, not only the requester, may withdraw. The request row stays immutable and retained; SQL 0043 records the withdrawal in a separate append-only table, and history shows the row as `withdrawn` with `withdrawn_at`. A withdrawn request no longer blocks the same name or counts toward the unexpired budget. A second withdrawal or one after expiry returns `ENROLLMENT_NOT_PENDING`/409. The audit event `server.identity_enrollment_withdrawn` carries the request's operation and enrollment IDs, not the name. Withdrawal never verifies a name or grants access. Matching stays exact (ADR 0028): withdrawing `Alice` leaves a pending `alice` untouched; normalized-name deduplication waits for authenticated identity resolution.
