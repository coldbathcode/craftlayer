# CraftLayer

**Plan and progress:** [master plan](docs/MASTER_PLAN.md) · [status board](docs/plan/STATUS.md).

One self-hostable Core for safe family Minecraft management and coordinated AI agents. The immediate plan is preserving/adopting the existing server, verified player access/backups, then secure Docker provisioning; agent, coding and research capabilities remain on the roadmap.

**Chapters 00–02 are implemented and verified locally.** This preview includes private local accounts, owner setup/recovery, organization roles and scoped access, adult invitations, child accounts, sessions/audit, an account console, typed API contracts and the private Docker stack. The server provider gateway adds encrypted connections, conservative routing, persistent stop and durable budgets. The Chapter 03 simulation fleet runtime is verified locally, including restart, Redis loss and worker crash/partition drills, and its review was accepted on 2026-11-15. Family server management and the AI player harness are being built in the order set by the [master plan](docs/MASTER_PLAN.md). Authorization and the next step are stated only on the [status board](docs/plan/STATUS.md#authorization-and-next-step).

Core must work without CraftLayer Cloud, an entitlement service or required telemetry. Cloud remains a separate future service consuming public Core interfaces.

## Try the family prototype

Run `pnpm prototype:up`, then open **http://127.0.0.1:3001/servers** (the command prints a different loopback URL if that port is occupied). Private parent/viewer/child sign-in details are generated in `.craftlayer-prototype/START-HERE.md`. Try simulated servers, players, activity and persistent pending identity requests. Open **http://127.0.0.1:3001/nodes** for host enrollment, real local Docker inventory and the Family Survival deployment preview; the prototype guide explains the foreground inventory agent. `pnpm prototype:down` stops the separate prototype while retaining its data. [Prototype guide](docs/development/prototype.md).

This prototype uses synthetic server data, grants no game access, and leaves the existing installation/Contabo/worlds untouched. F2 authenticated identities, allowlists and backups remain in progress.

## Run the foundation

With Node 22.23.3, pnpm 10.23.0, Docker and Compose v2:

```bash
git clone https://github.com/coldbathcode/craftlayer.git
cd craftlayer
pnpm install --frozen-lockfile
pnpm setup:local
pnpm stack:up
```

Open **http://127.0.0.1:3000**. Only the web edge is published, on loopback. Setup generates local random credentials; no provider key or cloud account is needed. Follow the [developer quickstart](docs/development/quickstart.md) for prerequisites, commands, host development and troubleshooting. Open **http://127.0.0.1:3000/account** for first-owner setup and administration. Follow the [identity/recovery runbook](docs/development/identity-and-recovery.md). New installations require owner setup; preserve existing account state. Open **http://127.0.0.1:3000/servers** after building the current code for the local observation dashboard; configure an approved source using the [management runbook](docs/development/minecraft-management.md). Existing running installations are not automatically upgraded by a Git push. Production release hardening remains Chapter 09.

## Build and check

```bash
pnpm check
pnpm build
pnpm test:db
pnpm check:stack
pnpm test:offline
pnpm exec playwright install chromium
pnpm test:e2e
pnpm test:identity-ui
pnpm test:server-ui
pnpm test:provider-stack
```

Foundation browser/stack checks require the running stack. Database, identity UI and server UI checks create disposable installations and clean up only their own resources. See [the provider review](docs/reviews/02-provider-gateway.md), [provider runbook](docs/development/providers-and-budgets.md), [the identity review](docs/reviews/01-identity-and-rbac.md) and [foundation review](docs/reviews/00-foundation.md) for results, exact coverage and unverified features; no claim is made that later chapter behavior is implemented.

## Plan and agent instructions

- [Documentation map](docs/README.md): requirements, architecture, schema, security, API, UI, AI runtime and operational plans.
- [Current status](docs/delivery/status.md) and [build log](docs/delivery/build-log.md): exact stopping point and evidence.
- [Roadmap](docs/delivery/roadmap.md) and [original chapter backlog](docs/delivery/backlog.md): twelve chapter specifications with dependencies and acceptance criteria.
- [AGENTS.md](AGENTS.md): shared Codex/Claude Code instructions; Claude Code also reads [CLAUDE.md](CLAUDE.md).
- [F1 handoff](docs/delivery/handoffs/F1-control-plane.md) and [management runbook](docs/development/minecraft-management.md): local dashboard/API, approved sources and evidence.

**Every build step updates the plan, commits and pushes to `main`.** This is the user's standing instruction. Authorization and the next step are stated only on the [status board](docs/plan/STATUS.md#authorization-and-next-step); this README does not restate them. [Current status](docs/delivery/status.md) and the [build log](docs/delivery/build-log.md) keep the dated engineering evidence. [Unified reconciliation](docs/delivery/unified-reconciliation.md) and the [Minecraft track](docs/delivery/minecraft-track.md) define F0–F3, which the master plan reorders into milestones A–E. Production and VPS operations always need the owner's separate approval.

## Milestones

| Milestone | Chapters | State / outcome |
| --- | --- | --- |
| Foundation | 00 | Implemented and verified; review evidence available |
| Secure accounts | 01 | Implemented and verified; accepted for advancement |
| Provider gateway | 02 | Implemented and verified; accepted for advancement |
| Fleet runtime | 03 | Implemented and verified; [review](docs/reviews/03-fleet-engine.md) accepted 2026-11-15 |
| Family management | F0–F3 | Reordered into master plan milestones A–E; state on the [status board](docs/plan/STATUS.md) |
| Minecraft vertical slice | 04–06 | Chapter 04 carried by master plan milestone G (state on the status board); 05–06 planned: Kid Mode and 2–3 cooperating bots |
| Extensible Core | 07–08 | Planned: more providers, isolated coding and cited research |
| Self-hosted release | 09 | Planned: backups, upgrades, release images and security review |
| Separate Cloud | 10–11 | Design first; optional implementation in another repository |

The original [blueprint v0.2](docs/source/CraftLayer_Build_Blueprint.md) is preserved unchanged. The initial planning handoff was followed by the Chapters 00–02 builds recorded in Git and delivery documents.

## Repository and licensing

Source: [coldbathcode/craftlayer](https://github.com/coldbathcode/craftlayer). Local work tracks `origin/main`; no GitHub Project board has been created. [GitHub setup](docs/delivery/github-setup.md) describes optional settings and issue organization.

Apache-2.0 remains the blueprint's candidate license; it has not been adopted and no license grant is made here. Dependency/license review and the final choice remain release decisions. Domain/trademark clearance, game compatibility, real provider behavior and Cloud pricing remain in [the risk register](docs/delivery/risks-and-decisions.md).

For the separate playable VPS server, `pnpm minecraft:playtest:prepare` prepares a pinned Java-only Compose bundle without accepting EULA or starting anything. See the [playtest guide](docs/development/minecraft-playtest.md) for the target/identity/storage/recovery steps before deployment.
