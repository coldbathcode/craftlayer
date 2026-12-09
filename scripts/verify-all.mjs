// One reproducible command for chapter-boundary evidence: every check hosted CI runs
// across its jobs (unit, database, local stack, offline, every browser suite and the
// isolated stack drills), one after another, stopping at the first failure.
// The local stack steps use a disposable Compose project with its own name,
// credentials, volumes and port, removed afterwards; an existing installation is
// never touched. A failed cleanup fails the command.
// SIGINT or SIGTERM (Ctrl-C) stops the running step, starts no further step, then
// removes the disposable project as usual and exits 130 or 143, also when the
// signal arrives during that cleanup; a failed cleanup is still reported. Steps run in their own process group, so a Ctrl-C reaches them
// only through this script and never the cleanup.
// `--list` prints the steps; tests/unit/verification-coverage.test.ts keeps them
// equal to the CI workflow and covers the isolation and cleanup rules.
// Prerequisites: Docker on a local Unix socket and `pnpm exec playwright install chromium`.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { constants, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { pinLocalDocker } from "./lib/local-docker.mjs";
import { steps, verifyAll } from "./lib/verify-all.mjs";

if (process.argv.includes("--list")) {
  for (const step of steps) console.log(`pnpm ${step}`);
  process.exit(0);
}

const interrupt = new AbortController();
for (const name of ["SIGINT", "SIGTERM"])
  process.on(name, () => {
    if (interrupt.signal.aborted) return;
    console.error(`\nverify:all: ${name} received; stopping and cleaning up`);
    interrupt.abort(name);
  });

// Runs a command in its own process group; an abort signals that whole group.
function run({ command, args, cwd, env, signal }) {
  return new Promise((settle) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: "inherit",
      detached: true,
    });
    const stop = () => {
      try {
        process.kill(-child.pid, signal.reason);
      } catch {}
    };
    signal?.addEventListener("abort", stop, { once: true });
    const done = (status) => {
      signal?.removeEventListener("abort", stop);
      settle(status);
    };
    child.on("error", () => done(1));
    child.on("exit", (code) => done(code ?? 1));
  });
}

pinLocalDocker();
const socket = createServer();
await new Promise((accept) => socket.listen(0, "127.0.0.1", accept));
const port = socket.address().port;
await new Promise((accept) => socket.close(accept));

const failures = await verifyAll({
  root: resolve(import.meta.dirname, ".."),
  baseEnv: process.env,
  project: `craftlayer-verify-all-${process.pid}-${randomBytes(3).toString("hex")}`,
  directory: mkdtempSync(join(tmpdir(), "craftlayer-verify-all-")),
  port,
  exec: run,
  readCredentials: (directory) =>
    parseEnv(readFileSync(join(directory, ".env"), "utf8")),
  removeDirectory: (directory) =>
    rmSync(directory, { recursive: true, force: true }),
  log: (line) => console.log(line),
  signal: interrupt.signal,
});
for (const failure of failures) console.error(`FAIL: verify:all: ${failure}`);
// An interrupt fails the run whenever it arrived, including during the cleanup.
if (interrupt.signal.aborted) {
  if (!failures.length)
    console.error(
      `FAIL: verify:all: interrupted by ${interrupt.signal.reason}`,
    );
  process.exit(128 + constants.signals[interrupt.signal.reason]);
}
if (failures.length) process.exit(1);
console.log(`PASS: verify:all (${steps.length} steps)`);
