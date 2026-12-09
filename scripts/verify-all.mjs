// One reproducible command for chapter-boundary evidence: every check hosted CI runs
// across its jobs (unit, database, local stack, offline, every browser suite and the
// isolated stack drills), one after another, stopping at the first failure.
// The local stack steps use a disposable Compose project with its own name,
// credentials, volumes and port, removed afterwards; an existing installation is
// never touched. A failed cleanup fails the command.
// `--list` prints the steps; tests/unit/verification-coverage.test.ts keeps them
// equal to the CI workflow and covers the isolation and cleanup rules.
// Prerequisites: Docker on a local Unix socket and `pnpm exec playwright install chromium`.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { pinLocalDocker } from "./lib/local-docker.mjs";
import { steps, verifyAll } from "./lib/verify-all.mjs";

if (process.argv.includes("--list")) {
  for (const step of steps) console.log(`pnpm ${step}`);
  process.exit(0);
}

pinLocalDocker();
const socket = createServer();
await new Promise((accept) => socket.listen(0, "127.0.0.1", accept));
const port = socket.address().port;
await new Promise((accept) => socket.close(accept));

const failures = verifyAll({
  root: resolve(import.meta.dirname, ".."),
  baseEnv: process.env,
  project: `craftlayer-verify-all-${process.pid}-${randomBytes(3).toString("hex")}`,
  directory: mkdtempSync(join(tmpdir(), "craftlayer-verify-all-")),
  port,
  exec: ({ command, args, cwd, env }) =>
    spawnSync(command, args, { cwd, env, stdio: "inherit" }).status ?? 1,
  readCredentials: (directory) =>
    parseEnv(readFileSync(join(directory, ".env"), "utf8")),
  removeDirectory: (directory) =>
    rmSync(directory, { recursive: true, force: true }),
  log: (line) => console.log(line),
});
if (failures.length) {
  for (const failure of failures) console.error(`FAIL: verify:all: ${failure}`);
  process.exit(1);
}
console.log(`PASS: verify:all (${steps.length} steps)`);
