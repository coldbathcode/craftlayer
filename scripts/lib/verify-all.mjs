// Logic behind `pnpm verify:all` (scripts/verify-all.mjs), kept free of process and
// Docker side effects so tests/unit/verification-coverage.test.ts can drive it.
import { checkedInComposeEnv } from "./compose-file.mjs";

/** Every check hosted CI runs across its jobs, in CI order. */
export const steps = [
  "audit:prod",
  "sbom:prod",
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

/** Steps that run against the local Compose stack (and the cleanup after them). */
export const stackSteps = new Set([
  "setup:local",
  "compose:check",
  "stack:up",
  "check:stack",
  "test:e2e",
]);

/**
 * Environment for the local stack steps: a disposable Compose project with its own
 * name (so its own containers, network and volumes), its own credentials file in a
 * temporary directory instead of the checkout's .env, and its own loopback port.
 * COMPOSE_FILE names the checked-in file only, so an untracked
 * docker-compose.override.yml in the checkout is never merged into the project.
 * Inherited CRAFTLAYER_* and COMPOSE_* settings are dropped so nothing points back
 * at an existing installation. Process variables win over .env files in both
 * Compose interpolation and node --env-file, so these values hold everywhere.
 */
export function isolatedEnv(base, { root, project, directory, port }) {
  const env = Object.fromEntries(
    Object.entries(base).filter(([key]) => !key.startsWith("CRAFTLAYER_")),
  );
  return {
    ...checkedInComposeEnv(env, root),
    COMPOSE_PROJECT_NAME: project,
    COMPOSE_ENV_FILES: `${directory}/.env`,
    CRAFTLAYER_HTTP_PORT: String(port),
    CRAFTLAYER_PUBLIC_URL: `http://127.0.0.1:${port}`,
    CRAFTLAYER_TEST_URL: `http://127.0.0.1:${port}`,
  };
}

/**
 * Runs every step, stopping at the first failure, then removes the disposable
 * project (containers, volumes, locally built images) and its directory. A failed
 * cleanup fails the run even when every step passed. The other steps get the
 * caller's environment unchanged, as in CI; each of them isolates itself.
 *
 * An aborted `signal` (abort reason: the signal name, such as "SIGINT") stops the
 * run: no further step starts, and the cleanup still runs and is still checked.
 * Steps get the signal so the caller can stop the running one; the cleanup does
 * not, so an interrupt never cuts the cleanup short. An interrupt that arrives
 * during the cleanup is still reported, so an interrupted run never passes.
 *
 * exec({ command, args, cwd, env, signal }) returns an exit status (or a promise
 * of one); readCredentials(dir) returns the variables setup-local wrote to
 * dir/.env; removeDirectory(dir) throws on failure.
 */
export async function verifyAll({
  root,
  baseEnv,
  project,
  directory,
  port,
  exec,
  readCredentials,
  removeDirectory,
  log = () => {},
  signal,
}) {
  if (!/^craftlayer-verify-all-[a-z0-9-]+$/.test(project))
    throw new Error(`Refusing a non-disposable Compose project: ${project}`);
  let stackEnv = isolatedEnv(baseEnv, { root, project, directory, port }),
    stackTouched = false,
    interruptReported = false;
  const failures = [];
  try {
    for (const step of steps) {
      if (signal?.aborted) {
        interruptReported = true;
        failures.push(`interrupted by ${signal.reason} before pnpm ${step}`);
        break;
      }
      log(`\n=== verify:all: pnpm ${step}`);
      if (step === "stack:up") stackTouched = true;
      const env = stackSteps.has(step) ? stackEnv : baseEnv;
      // setup:local writes credentials to the working directory's .env, so run it
      // in the disposable directory: the checkout's .env is never read or changed.
      const status =
        step === "setup:local"
          ? await exec({
              command: process.execPath,
              args: [`${root}/scripts/setup-local.mjs`],
              cwd: directory,
              env,
              signal,
            })
          : await exec({
              command: "pnpm",
              args: [step],
              cwd: root,
              env,
              signal,
            });
      if (signal?.aborted) {
        interruptReported = true;
        failures.push(`pnpm ${step} interrupted by ${signal.reason}`);
        break;
      }
      if (status !== 0) {
        failures.push(`pnpm ${step} exited ${status}`);
        break;
      }
      if (step === "setup:local")
        stackEnv = {
          ...stackEnv,
          ...readCredentials(directory),
          ...isolatedEnv({}, { root, project, directory, port }),
        };
    }
  } finally {
    if (stackTouched) {
      log(`\n=== verify:all: removing disposable Compose project ${project}`);
      const status = await exec({
        command: "docker",
        args: [
          "compose",
          "down",
          "--volumes",
          "--remove-orphans",
          "--rmi",
          "local",
        ],
        cwd: root,
        env: stackEnv,
      });
      if (status !== 0)
        failures.push(`cleanup of Compose project ${project} exited ${status}`);
    }
    try {
      removeDirectory(directory);
    } catch (error) {
      failures.push(`cleanup of ${directory} failed: ${error.message}`);
    }
    if (signal?.aborted && !interruptReported)
      failures.push(`interrupted by ${signal.reason} during cleanup`);
  }
  return failures;
}
