# Full-project review — 2026-11-02

**Type:** cross-cutting engineering review, not a chapter acceptance decision. **Implementation state:** reviewed only; no code changed by this review. **Acceptance decision:** not applicable. **Reviewer:** local engineering self-review; independent review unassigned. **Date:** 2026-11-02 UTC. **Commit/tree:** `5271b9f` (`HEAD == origin/main`) with five pre-existing modified files preserved. **Authorized scope:** read-only review of code, documentation, tests and the running local prototype; no production, Minecraft, provider, deployment or irreversible action.

## Method and evidence

The review inspected the repository end to end: delivery documents and chapter plans, API/web/worker packages, database migrations, Compose and image definitions, CI, browser/e2e harnesses, and the running synthetic prototype. It exercised the parent dashboard and account console through the browser and reproduced reported behavior rather than inferring it from code alone.

| Check / procedure | Result | Limit |
| --- | --- | --- |
| `pnpm check` (lint/boundaries, typecheck, unit tests, docs) | PASS; 258 unit tests across 26 files, docs structure PASS | Run against the preserved dirty tree at `5271b9f` |
| Prototype stack (`docker ps`, HTTP 200 on `/servers`) | PASS; api/web/worker/postgres/redis healthy, only web published on loopback `:3001` | Synthetic data only; no game server connected |
| Browser walkthrough of `/servers` and `/account` | PASS; no console, page or failed-request errors; parent/viewer/child views render | Desktop 1440px; no screen-reader or real-family test |
| "Observe approved source" journey | Reproduced the contradiction described in RV-04 | Simulated source only |
| `git` remote/branch comparison | `HEAD` equals `origin/main`; working tree dirty (five files) | Whole-tree cleanliness cannot be claimed |
| `pnpm test:db`, `pnpm test:integration`, `pnpm test:e2e`, `pnpm test:server-ui`, `pnpm test:runtime-stack` | Not run by this review | No claim of fresh evidence for these suites |
| Contabo, Minecraft container, backups, identities, public edge | Not touched or inspected | Explicitly outside review authority |

This review does not certify security, family readiness, production readiness or Minecraft compatibility. Its findings are code and process observations with proposed fixes.

## Findings

Severity reflects impact if left unaddressed in the current authorized scope. IDs are stable for backlog tracking; they are not chapter tasks and grant no authorization.

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| RV-01 | High | CL-03-07 implementation is stranded uncommitted and is described in delivery text as "unrelated", while README/backlog call the task "next" or "Not started" | `git status`; [status](../delivery/status.md); [backlog](../delivery/backlog.md); [README](../../README.md) |
| RV-02 | High | The API has no proxy trust configuration, so all requests arriving through the Next rewrite share one client IP for rate limiting, denial audit and lockout | `apps/api/src/app.ts`; `apps/web/next.config.mjs`; `packages/auth/src/index.ts` |
| RV-03 | High | Management-operation and identity-enrollment limits are lifetime counters with no purge, producing a permanent `429` after enough ordinary use | `packages/minecraft-control/src/index.ts` |
| RV-04 | High | A successful "Observe" reports that the capture time was updated even when the source timestamp is unchanged and the card still reads "Stale observation" | `apps/web/src/app/servers/server-console.tsx`; `packages/minecraft-control/src/index.ts` |
| RV-05 | Medium-high | Child accounts receive mission/agent/event/stop grants across an assigned world, wider than the approved-preset and own-mission boundary | `packages/core/src/permissions.ts`; `packages/auth/src/index.ts` |
| RV-06 | Medium | Pending-enrollment listing is ordered by random UUID rather than time, and duplicate pending requests are accepted | `packages/minecraft-control/src/index.ts`; migration 0017 |
| RV-07 | Medium | Permission identifiers are duplicated between SQL seeds and TypeScript with no compile-time or test guard against drift or typos | `packages/core/src/permissions.ts`; migrations 0002/0016/0017 |
| RV-08 | Medium | Authorization and next-task descriptions disagree across README, status, backlog and the Minecraft track | `README.md`; [status](../delivery/status.md); [backlog](../delivery/backlog.md); [track](../delivery/minecraft-track.md) |
| RV-09 | Medium | The dashboard browser suite is not in CI, and the gated e2e spec silently skips when its wrapper is absent | `.github/workflows/ci.yml`; `tests/e2e/servers.spec.ts` |
| RV-10 | Medium | No `LICENSE`, `NOTICE` or SBOM exists although the project is described as open-source and Chapter 09 requires a licence/supply-chain gate | repository root; [Chapter 09](../chapters/09-self-hosted-release.md); risk decision D-01 |

## Detail and proposed fixes

### RV-01 — Finish and publish CL-03-07 first

The five modified files (`packages/runtime/src/events.ts`, `packages/runtime/src/models.ts`, `scripts/check-local-secrets.mjs`, `scripts/test-runtime-stack.mjs`, `tests/integration/auth.integration.test.ts`) form one coherent Chapter 03 task: a dedicated `event:read` grant, budget-block classification, integration coverage and fault-injection drills. They are not unrelated edits.

Proposed fix: run `pnpm test:runtime-stack` against disposable containers, record the exact result, update the Chapter 03 review/status/backlog, then commit only those five files and push. Add a guard so the state cannot recur: a build-step check that fails when the tree contains modified files not listed in the current task record, and status text that names each preserved file by path and hash.

### RV-02 — Resolve client addresses at the trusted edge

Fastify is constructed without `trustProxy`, so `request.ip` is the socket peer. Through the Next rewrite the peer is the web container. Consequences: `login-ip` (30/min), `reset-ip` (10/min) and `denial-audit` become global buckets, one client can lock every adult out, and audit records a container address.

Proposed fix: add an explicit, default-off `CRAFTLAYER_TRUST_PROXY` setting, set it in Compose to the private edge network only, and have the edge overwrite rather than append `X-Forwarded-For`. Add tests proving two forwarded addresses receive independent buckets and that an untrusted direct caller cannot spoof the header.

### RV-03 — Make limits reclaimable and failures explainable

`#admit` counts every `management_operations` row for an environment (ceiling 10,000) and enrollment creation counts every enrollment row for a server (ceiling 200), including expired or completed ones. Normal retries can permanently disable adopt/observe/enroll for that scope. Identity enrollments also have no dedupe, so repeated clicks consume the allowance quickly.

Proposed fix: count only live or recent work (`state = 'running'`, plus a rolling window for terminal rows; `expires_at > now()` for enrollments), add a dated unique constraint or content idempotency for pending requests, and add an audited worker retention job that removes terminal operations after the policy horizon while `audit_events` remains the permanent record. Return the limiting dimension and retry guidance in the error.

### RV-04 — Report observation freshness truthfully

Freshness is derived from the source-supplied `observed_at` with a 60-second window. A re-read of the static simulated capture legitimately yields the same timestamp, yet the UI announces an update. On real adapters this would train operators to trust a stale-success message.

Proposed fix: include the resulting observation/freshness in the operation response and word the message from the data ("Source capture unchanged — 42 minutes old"). For the synthetic prototype, optionally advance the simulated capture timestamp so testers can see a fresh result, while keeping real adapters honest.

### RV-05 — Narrow child grants

`childPermissions` grants `mission:read`, `mission:pause`, `mission:cancel`, `preset:launch`, `stop:request`, `agent:read` and `event:read` on each assigned world, so a child can affect missions that did not originate from an approved preset. This is broader than the child-account invariant of approved presets and assigned worlds only.

Proposed fix: split world-scoped child grants from adult mission control, keep observation and approved-preset launch, and enforce "own or preset-originated mission" in the mission service rather than relying on grants alone. Cover with a negative test in which a child attempts to pause an adult mission.

Follow-up (issue #5, 2026-12-08): child world grants are now observation plus `preset:launch` only (`childWorldPermissions`), for new children and for explicit adult grants; migration 0042 removes mission control and stop grants that existing children hold and bumps their membership version. The runtime mission and stop services already deny every non-adult, which is stricter than "own or preset-originated"; that per-mission rule must be added when preset launch is implemented. Negative tests cover a child pausing, cancelling and stopping an adult's mission, including with legacy world grants.

### RV-06 — Order and deduplicate enrollment requests

Both the server list and the pending-enrollment page use `order by id` over UUID primary keys, so display order is arbitrary and does not reflect recency. Duplicate submission is accepted and expires only implicitly.

Proposed fix: order by `(created_at, id)` with a composite cursor, expose expiry and a withdraw action, and enforce one pending request per `(server, edition, normalized name)`.

### RV-07 — Guard the permission registry

`rolePermissions` is an unconstrained literal object, so a mistyped permission compiles and silently denies at runtime; the same identifiers are also written by hand in migrations.

Proposed fix: constrain the object with `satisfies Record<RoleName, readonly Permission[]>`, add a unit test comparing migration seed values with the TypeScript registry, and derive management kinds/limits from one exported definition where practical.

### RV-08 — Make one status statement authoritative

README describes CL-03-07 as the next authorized task and says F2 onward needs authorization; status records F2/F2.5/F3 local capability work as authorized; backlog marks CL-03-07 "Not started"; the Minecraft track still says F2.5/F3 are gated. These are historical layers written at different times, but readers cannot tell which is current.

Proposed fix: keep `status.md` as the single current checkpoint, have README/backlog/track link to it for authorization state instead of restating it, and add a documentation check that rejects a backlog "Not started" state for a task that status describes as implemented or in progress.

Follow-up (issue #8, 2026-12-09): the master plan's [status board](../plan/STATUS.md#authorization-and-next-step) had already become the quick view that `status.md` defers to, so its new "Authorization and next step" section is the single source rather than `status.md`, which stays the dated checkpoint history. README, the documentation map, roadmap, backlog and track link to it and no longer restate authorization. `scripts/check-plan-drift.mjs` (run by `pnpm docs:check`) rejects restated authorization, a missing board link, and a backlog or track "Not started"/"Planned" row for a task named in a `status.md` heading or carried by a board step or milestone that is In progress, Built or Done (through the master plan relationship table or a plan file's "Maps to" column). Tables or rows it cannot read are errors, and negated restrictions ("is not authorized") are allowed.

### RV-09 — Run the dashboard browser suite in CI

`tests/e2e/servers.spec.ts` skips unless `CRAFTLAYER_SERVER_E2E=1`, and only `scripts/test-server-ui.mjs` sets that up. CI runs `test:e2e` but not `test:server-ui`, so the dashboard journey never executes on a pull request.

Proposed fix: add `pnpm test:server-ui` to CI (or make the spec provision its own disposable installation), and document the resulting runtime cost. Also add a single `pnpm verify:all` umbrella covering db, integration, e2e and stack checks so chapter-boundary evidence is one reproducible command.

### RV-10 — Adopt the licence and supply-chain artifacts

The project is described as open-source, D-01 names Apache-2.0 as the candidate, and Chapter 09 requires a licence and dependency review, but no licence file, notices or SBOM exist.

Proposed fix: resolve D-01, add `LICENSE`/`NOTICE` and package metadata, and generate an SBOM in CI alongside a production dependency audit.

## Confirmed strengths

- Tenant isolation is structural: forced RLS, tenant-scoped foreign keys, restricted runtime/migrator/identity roles and transaction-local organization context.
- Mutating management operations are durable, idempotent, fenced and audited, with replay protection and explicit version conflicts.
- The observation surface is genuinely read-only: no Docker socket, no RCON, private-address-only Java status, bounded reads and untrusted fields discarded.
- Provider routing fails closed on unknown or stale prices and never enables paid fallback automatically.
- Secrets are generated per installation, file modes are restrictive, log redaction is configured and Compose publishes only the loopback web edge.
- The browser and stack test harnesses create disposable installations and avoid the user's real data.

## Review decision and handoff

- [x] Findings are evidence-based and reproducible from the recorded commands.
- [x] No production, Minecraft or provider action was taken.
- [x] Recommendations grant no implementation authorization.
- [ ] Findings scheduled and fixed (tracked as REV-01–REV-10 in the backlog).

Decision: **review complete; recommendations only**. The plan additions are recorded in the [backlog](../delivery/backlog.md), [status](../delivery/status.md) and [risk register](../delivery/risks-and-decisions.md). Implementation of any item requires the usual task authorization and build-step evidence.
