// One reproducible command for chapter-boundary evidence: every check hosted CI runs
// across its jobs (unit, database, local stack, offline, every browser suite and the
// isolated stack drills), one after another, stopping at the first failure.
// `--list` prints the steps; tests/unit/verification-coverage.test.ts keeps them
// equal to the CI workflow.
// Prerequisites: Docker on a local Unix socket and `pnpm exec playwright install chromium`.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const steps = [
  "check",
  "build",
  "test:db",
  "setup:local",
  "compose:check",
  "stack:up",
  "check:stack",
  "test:offline",
  "test:e2e",
  "test:identity-ui",
  "test:provider-stack",
  "test:runtime-stack",
  "test:server-ui",
  "test:family-ui",
];

if (process.argv.includes("--list")) {
  for (const step of steps) console.log(`pnpm ${step}`);
  process.exit(0);
}

const root = resolve(import.meta.dirname, "..");
const pnpm = (args) =>
  spawnSync("pnpm", args, { cwd: root, stdio: "inherit" }).status;
const stackRunning = () =>
  spawnSync("docker", ["compose", "ps", "--status", "running", "--quiet"], {
    cwd: root,
    encoding: "utf8",
  }).stdout?.trim() !== "";

// Leave an installation the user already had running as it was; only stop a stack
// this command started.
let startedStack = false,
  failed;
try {
  for (const step of steps) {
    if (step === "stack:up") startedStack = !stackRunning();
    console.log(`\n=== verify:all: pnpm ${step}`);
    const status = pnpm([step]);
    if (status !== 0) {
      failed = `pnpm ${step} exited ${status}`;
      break;
    }
  }
} finally {
  if (startedStack) pnpm(["stack:down"]);
}
if (failed) {
  console.error(`FAIL: verify:all stopped at ${failed}`);
  process.exit(1);
}
console.log(`PASS: verify:all (${steps.length} steps)`);
