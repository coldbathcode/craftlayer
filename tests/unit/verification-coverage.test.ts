import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stackSteps, steps, verifyAll } from "../../scripts/lib/verify-all.mjs";

// RV-09: every browser suite runs in CI, `pnpm verify:all` runs exactly what CI runs,
// and a gated browser spec fails loudly instead of skipping outside its wrapper.

const scripts: Record<string, string> = JSON.parse(
  readFileSync("package.json", "utf8"),
).scripts;
// pnpm test:offline runs this file in an image whose build context leaves out
// .github (see .dockerignore) and says so with this flag. Everywhere else, including
// pnpm check in CI, a missing workflow file fails the suite.
const offlineImage = process.env.CRAFTLAYER_OFFLINE_IMAGE === "1";
const ciSteps = (
  offlineImage ? "" : readFileSync(".github/workflows/ci.yml", "utf8")
)
  .split("\n")
  .flatMap((line) => /^\s*- run: (.+)$/.exec(line)?.[1]?.split("&&") ?? [])
  .map((command) => command.trim())
  .filter(
    (command) =>
      command.startsWith("pnpm ") &&
      !command.startsWith("pnpm install") &&
      !command.startsWith("pnpm exec playwright install"),
  );
// playwright.config.ts picks one suite per run from its CRAFTLAYER_*_E2E flag.
const suiteFlags = new Map(
  [
    ...readFileSync("playwright.config.ts", "utf8").matchAll(
      /process\.env\.(CRAFTLAYER_\w+_E2E) === "1"\s*\?\s*"(\w+)"/g,
    ),
  ].map(([, flag, suite]) => [suite, flag]),
);
const gatedSuites = readdirSync("tests/e2e")
  .filter((file) => file.endsWith(".spec.ts") && file !== "foundation.spec.ts")
  .map((file) => file.replace(/\.spec\.ts$/, ""));
const flagOf = (suite: string) => {
  const flag = suiteFlags.get(suite);
  if (!flag)
    throw new Error(`${suite}.spec.ts has no flag in playwright.config.ts`);
  return flag;
};
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !key.startsWith("CRAFTLAYER_") && key !== "CI",
  ),
);
const listTests = (env: Record<string, string>) =>
  spawnSync(
    process.execPath,
    [
      "node_modules/@playwright/test/cli.js",
      "test",
      "--list",
      "--reporter=list",
    ],
    { env: { ...cleanEnv, ...env }, encoding: "utf8", timeout: 30_000 },
  );

describe("verification coverage", () => {
  it.skipIf(offlineImage)("verify:all runs exactly the checks CI runs", () => {
    expect(scripts["verify:all"]).toBe("node scripts/verify-all.mjs");
    const listed = spawnSync(
      process.execPath,
      ["scripts/verify-all.mjs", "--list"],
      { encoding: "utf8" },
    );
    expect(listed.status).toBe(0);
    const steps = listed.stdout.trim().split("\n");
    expect(new Set(steps).size).toBe(steps.length);
    expect([...steps].sort()).toEqual([...new Set(ciSteps)].sort());
    for (const step of steps)
      expect(scripts[step.replace(/^pnpm /, "")], step).toBeDefined();
  });

  it.skipIf(offlineImage)("runs every browser suite's wrapper in CI", () => {
    expect(ciSteps).toContain("pnpm test:e2e");
    const wrappers = ciSteps
      .flatMap((step) => {
        const command = scripts[step.replace(/^pnpm /, "")] ?? "";
        return command.match(/scripts\/[\w-]+\.mjs/g) ?? [];
      })
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    expect(gatedSuites.length).toBeGreaterThan(0);
    for (const suite of gatedSuites)
      expect(wrappers, `${suite}.spec.ts wrapper not in CI`).toContain(
        `${flagOf(suite)}: "1"`,
      );
    for (const name of Object.keys(scripts).filter((name) =>
      /^test:.+-ui$/.test(name),
    ))
      expect(ciSteps, `${name} not in CI`).toContain(`pnpm ${name}`);
  });

  it("selects only the foundation suite by default", () => {
    const result = listTests({});
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("foundation.spec.ts");
    for (const suite of gatedSuites)
      expect(result.stdout).not.toContain(`${suite}.spec.ts`);
  });

  it.each(gatedSuites)(
    "fails the %s suite outside its wrapper instead of skipping",
    (suite) => {
      const result = listTests({
        [flagOf(suite)]: "1",
      });
      // A skip would list the test and exit 0. (Spec imports load before the
      // wrapper check, so an unbuilt workspace can fail earlier; either is loud.)
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain("Total: 0 tests");
    },
  );
});

describe("verify:all isolation and cleanup", () => {
  type Call = {
    command: string;
    args: string[];
    cwd: string;
    env: Record<string, string | undefined>;
  };
  const project = "craftlayer-verify-all-4242-abc123",
    directory = "/tmp/craftlayer-verify-all-probe",
    root = "/checkout";
  // An existing installation's settings in the caller's shell, which must not leak.
  const baseEnv = {
    PATH: "/usr/bin",
    COMPOSE_PROJECT_NAME: "craftlayer",
    COMPOSE_FILE:
      "/checkout/docker-compose.yml:/checkout/docker-compose.override.yml",
    COMPOSE_ENV_FILES: "/checkout/.env",
    CRAFTLAYER_HTTP_PORT: "3000",
    CRAFTLAYER_TEST_URL: "http://127.0.0.1:3000",
    POSTGRES_PASSWORD: "existing-installation-password",
  };
  const runWith = (status: (call: Call) => number, removeFails = false) => {
    const calls: Call[] = [];
    const removed: string[] = [];
    const failures = verifyAll({
      root,
      baseEnv,
      project,
      directory,
      port: 41234,
      exec: (call: Call) => {
        calls.push(call);
        return status(call);
      },
      readCredentials: () => ({
        POSTGRES_PASSWORD: "disposable-password",
        CRAFTLAYER_HTTP_PORT: "3000",
      }),
      removeDirectory: (path: string) => {
        removed.push(path);
        if (removeFails) throw new Error("busy");
      },
    });
    return { calls, failures, removed };
  };
  const isDown = (call: Call) => call.args.join(" ").startsWith("compose down");

  it("runs every local stack step and the cleanup in a disposable project", () => {
    const { calls, failures, removed } = runWith(() => 0);
    expect(failures).toEqual([]);
    expect(removed).toEqual([directory]);
    const stackCalls = calls.filter(
      (call) =>
        stackSteps.has(call.args[0] ?? "") ||
        isDown(call) ||
        call.args[0]?.endsWith("scripts/setup-local.mjs"),
    );
    expect(stackCalls).toHaveLength(stackSteps.size + 1);
    for (const call of stackCalls) {
      expect(call.env.COMPOSE_PROJECT_NAME).toBe(project);
      // Only the checked-in file: no inherited or auto-loaded override files.
      expect(call.env.COMPOSE_FILE).toBe(`${root}/docker-compose.yml`);
      expect(call.env.COMPOSE_ENV_FILES).toBe(`${directory}/.env`);
      expect(call.env.CRAFTLAYER_HTTP_PORT).toBe("41234");
      expect(call.env.CRAFTLAYER_TEST_URL).toBe("http://127.0.0.1:41234");
    }
    // setup:local writes the disposable credentials, never the checkout's .env.
    const setup = calls.find((call) =>
      call.args[0]?.endsWith("scripts/setup-local.mjs"),
    );
    expect(setup?.cwd).toBe(directory);
    const up = calls.find((call) => call.args[0] === "stack:up");
    expect(up?.env.POSTGRES_PASSWORD).toBe("disposable-password");
    // Cleanup removes this project's containers, volumes and built images.
    const down = calls.filter(isDown);
    expect(down).toHaveLength(1);
    expect(down[0]?.args).toEqual([
      "compose",
      "down",
      "--volumes",
      "--remove-orphans",
      "--rmi",
      "local",
    ]);
    expect(calls.at(-1)).toBe(down[0]);
    // Every step ran, in order; the self-isolating ones keep the caller's environment.
    expect(
      calls
        .filter((call) => !isDown(call))
        .map((call) =>
          call.args[0]?.endsWith("scripts/setup-local.mjs")
            ? "setup:local"
            : call.args[0],
        ),
    ).toEqual(steps);
    for (const call of calls.filter(
      (call) => call.command === "pnpm" && !stackSteps.has(call.args[0] ?? ""),
    ))
      expect(call.env).toBe(baseEnv);
  });

  it("keeps the stack scripts free of their own project, file or env-file choice", () => {
    for (const step of stackSteps) {
      if (step === "setup:local") continue;
      expect(scripts[step], step).not.toMatch(
        /\s(-p|--project-name|-f|--file|--env-file)\s/,
      );
    }
  });

  it("refuses a project name that could be an existing installation", () => {
    for (const name of ["craftlayer", "craftlayer-server-ui-1", ""])
      expect(() =>
        verifyAll({
          root,
          baseEnv,
          project: name,
          directory,
          port: 1,
          exec: () => 0,
          readCredentials: () => ({}),
          removeDirectory: () => {},
        }),
      ).toThrow(/non-disposable/);
  });

  it("fails when the Compose cleanup fails, even after every step passed", () => {
    const { failures } = runWith((call) => (isDown(call) ? 1 : 0));
    expect(failures).toEqual([
      `cleanup of Compose project ${project} exited 1`,
    ]);
  });

  it("reports both a failed step and a failed cleanup", () => {
    const { calls, failures } = runWith((call) =>
      call.args[0] === "check:stack" || isDown(call) ? 1 : 0,
    );
    expect(calls.some((call) => call.args[0] === "test:e2e")).toBe(false);
    expect(failures).toEqual([
      "pnpm check:stack exited 1",
      `cleanup of Compose project ${project} exited 1`,
    ]);
  });

  it("fails when the disposable directory cannot be removed", () => {
    const { failures } = runWith(() => 0, true);
    expect(failures).toEqual([`cleanup of ${directory} failed: busy`]);
  });

  it("does not run Compose cleanup when it never started a stack", () => {
    const { calls, failures } = runWith((call) =>
      call.args[0] === "test:db" ? 2 : 0,
    );
    expect(calls.some(isDown)).toBe(false);
    expect(failures).toEqual(["pnpm test:db exited 2"]);
  });
});
