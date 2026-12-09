import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkedInComposeEnv } from "../../scripts/lib/compose-file.mjs";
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
    signal?: AbortSignal;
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
  const runWith = async (
    status: (call: Call) => number,
    removeFails = false,
    signal?: AbortSignal,
  ) => {
    const calls: Call[] = [];
    const removed: string[] = [];
    const failures = await verifyAll({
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
      signal,
    });
    return { calls, failures, removed };
  };
  const isDown = (call: Call) => call.args.join(" ").startsWith("compose down");

  it("runs every local stack step and the cleanup in a disposable project", async () => {
    const { calls, failures, removed } = await runWith(() => 0);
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

  it("refuses a project name that could be an existing installation", async () => {
    for (const name of ["craftlayer", "craftlayer-server-ui-1", ""])
      await expect(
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
      ).rejects.toThrow(/non-disposable/);
  });

  it("fails when the Compose cleanup fails, even after every step passed", async () => {
    const { failures } = await runWith((call) => (isDown(call) ? 1 : 0));
    expect(failures).toEqual([
      `cleanup of Compose project ${project} exited 1`,
    ]);
  });

  it("reports both a failed step and a failed cleanup", async () => {
    const { calls, failures } = await runWith((call) =>
      call.args[0] === "check:stack" || isDown(call) ? 1 : 0,
    );
    expect(calls.some((call) => call.args[0] === "test:e2e")).toBe(false);
    expect(failures).toEqual([
      "pnpm check:stack exited 1",
      `cleanup of Compose project ${project} exited 1`,
    ]);
  });

  it("fails when the disposable directory cannot be removed", async () => {
    const { failures } = await runWith(() => 0, true);
    expect(failures).toEqual([`cleanup of ${directory} failed: busy`]);
  });

  it("does not run Compose cleanup when it never started a stack", async () => {
    const { calls, failures } = await runWith((call) =>
      call.args[0] === "test:db" ? 2 : 0,
    );
    expect(calls.some(isDown)).toBe(false);
    expect(failures).toEqual(["pnpm test:db exited 2"]);
  });

  it("stops at an interrupt, then still removes and checks the project", async () => {
    const interrupt = new AbortController();
    const { calls, failures, removed } = await runWith(
      (call) => {
        if (call.args[0] !== "test:offline") return 0;
        interrupt.abort("SIGINT");
        return 130;
      },
      false,
      interrupt.signal,
    );
    const ran = calls.filter((call) => !isDown(call));
    expect(ran.at(-1)?.args[0]).toBe("test:offline");
    for (const call of ran) expect(call.signal).toBe(interrupt.signal);
    // The cleanup gets no signal: a second Ctrl-C cannot cut it short.
    const down = calls.filter(isDown);
    expect(down).toHaveLength(1);
    expect(down[0]?.signal).toBeUndefined();
    expect(down[0]?.env.COMPOSE_PROJECT_NAME).toBe(project);
    expect(removed).toEqual([directory]);
    expect(failures).toEqual(["pnpm test:offline interrupted by SIGINT"]);
  });

  it("reports a failed cleanup after an interrupt", async () => {
    const interrupt = new AbortController();
    const { failures } = await runWith(
      (call) => {
        if (isDown(call)) return 1;
        if (call.args[0] === "check:stack") interrupt.abort("SIGTERM");
        return 0;
      },
      false,
      interrupt.signal,
    );
    expect(failures).toEqual([
      "pnpm check:stack interrupted by SIGTERM",
      `cleanup of Compose project ${project} exited 1`,
    ]);
  });

  it("fails a run interrupted during a successful cleanup", async () => {
    const interrupt = new AbortController();
    const { calls, failures, removed } = await runWith(
      (call) => {
        if (isDown(call)) interrupt.abort("SIGTERM");
        return 0;
      },
      false,
      interrupt.signal,
    );
    // Every step ran and the cleanup finished, yet the run does not pass.
    expect(calls.filter((call) => !isDown(call))).toHaveLength(steps.length);
    expect(calls.filter(isDown)).toHaveLength(1);
    expect(removed).toEqual([directory]);
    expect(failures).toEqual(["interrupted by SIGTERM during cleanup"]);
  });

  it("runs nothing after an interrupt that arrived before the first step", async () => {
    const interrupt = new AbortController();
    interrupt.abort("SIGTERM");
    const { calls, failures, removed } = await runWith(
      () => 0,
      false,
      interrupt.signal,
    );
    expect(calls).toEqual([]);
    expect(removed).toEqual([directory]);
    expect(failures).toEqual([
      `interrupted by SIGTERM before pnpm ${steps[0]}`,
    ]);
  });
});

describe("Compose override files in disposable test projects", () => {
  it("pins COMPOSE_FILE to the checked-in file and drops inherited COMPOSE_* settings", () => {
    expect(
      checkedInComposeEnv(
        {
          PATH: "/usr/bin",
          COMPOSE_FILE: "/checkout/docker-compose.override.yml",
          COMPOSE_PROFILES: "extra",
          COMPOSE_PATH_SEPARATOR: ";",
        },
        "/checkout",
      ),
    ).toEqual({
      PATH: "/usr/bin",
      COMPOSE_FILE: "/checkout/docker-compose.yml",
    });
  });

  // `compose down --volumes` removes every volume the merged configuration names, so
  // a script that removes a project's volumes must choose its Compose files itself.
  it("names the Compose file in every script that removes a project's volumes", () => {
    const removers = readdirSync("scripts")
      .filter((file) => file.endsWith(".mjs"))
      .map((file) => [file, readFileSync(`scripts/${file}`, "utf8")] as const)
      .filter(([, source]) => /"compose"/.test(source))
      .filter(([, source]) => /"--volumes"/.test(source));
    expect(removers.map(([file]) => file)).toContain("test-identity-ui.mjs");
    for (const [file, source] of removers)
      expect(
        /"(?:-f|--file)",/.test(source) ||
          /\.\.\.checkedInComposeEnv\(process\.env, root\)/.test(source),
        `${file} lets Compose pick up an override file`,
      ).toBe(true);
  });
});

// The real entry script with fake `pnpm` and `docker` commands on PATH: a signal
// during a stack step must stop it and still remove the disposable project.
// pnpm test:offline mounts /tmp noexec (Docker's tmpfs default) on a read-only
// root, so the fakes cannot run there; pnpm check runs this everywhere else.
describe.skipIf(process.platform === "win32" || offlineImage)(
  "verify:all on a signal",
  () => {
    const interruptRun = async (
      signal: "SIGINT" | "SIGTERM",
      downStatus = 0,
      during: "step" | "cleanup" = "step",
    ) => {
      const work = mkdtempSync(join(tmpdir(), "craftlayer-verify-signal-"));
      try {
        const bin = join(work, "bin"),
          log = join(work, "calls.log"),
          ready = join(work, "ready");
        mkdirSync(bin);
        writeFileSync(
          join(bin, "pnpm"),
          `#!/bin/sh
echo "pnpm $*" >> "${log}"
if [ "$1" = "test:offline" ] && [ "${during}" = step ]; then
  trap 'echo "pnpm $1 stopped" >> "${log}"; exit 130' INT TERM
  touch "${ready}"
  while :; do sleep 0.1; done
fi
exit 0
`,
        );
        writeFileSync(
          join(bin, "docker"),
          `#!/bin/sh
echo "docker $* project=$COMPOSE_PROJECT_NAME file=$COMPOSE_FILE" >> "${log}"
if [ "${during}" = cleanup ]; then
  touch "${ready}"
  i=0
  while [ $i -lt 10 ]; do sleep 0.1; i=$((i + 1)); done
  echo "docker finished" >> "${log}"
fi
exit ${downStatus}
`,
        );
        chmodSync(join(bin, "pnpm"), 0o755);
        chmodSync(join(bin, "docker"), 0o755);
        const child = spawn(
          process.execPath,
          [resolve("scripts/verify-all.mjs")],
          {
            env: {
              ...cleanEnv,
              PATH: `${bin}:${process.env.PATH}`,
              DOCKER_HOST: "unix:///nonexistent/docker.sock",
              TMPDIR: work,
            },
            stdio: ["ignore", "pipe", "pipe"],
          },
        );
        let stderr = "";
        child.stderr.on("data", (chunk) => {
          stderr += chunk;
        });
        let stdout = "";
        child.stdout.on("data", (chunk) => {
          stdout += chunk;
        });
        const exited = new Promise<number | null>((settle) =>
          child.on("exit", (code) => settle(code)),
        );
        const deadline = Date.now() + 20_000;
        while (!existsSync(ready) && Date.now() < deadline)
          await new Promise((wait) => setTimeout(wait, 50));
        expect(existsSync(ready), stderr).toBe(true);
        child.kill(signal);
        const code = await exited;
        const calls = readFileSync(log, "utf8").trim().split("\n");
        const leftovers = readdirSync(work).filter((name) =>
          name.startsWith("craftlayer-verify-all-"),
        );
        return { code, calls, stdout, stderr, leftovers };
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    };

    it.each([
      ["SIGINT", 130],
      ["SIGTERM", 143],
    ] as const)(
      "stops the running step on %s and removes the project",
      async (signal, expected) => {
        const { code, calls, stderr, leftovers } = await interruptRun(signal);
        expect(code, stderr).toBe(expected);
        const offline = calls.indexOf("pnpm test:offline");
        expect(offline).toBeGreaterThan(0);
        // The step heard the signal, nothing after it ran, then the cleanup ran.
        expect(calls.slice(offline + 1, -1)).toEqual([
          "pnpm test:offline stopped",
        ]);
        expect(calls.at(-1)).toMatch(
          /^docker compose down --volumes --remove-orphans --rmi local project=craftlayer-verify-all-\d+-[0-9a-f]{6} file=\/.+\/docker-compose\.yml$/,
        );
        expect(leftovers).toEqual([]);
        expect(stderr).toContain(
          `FAIL: verify:all: pnpm test:offline interrupted by ${signal}`,
        );
      },
      30_000,
    );

    it.each([
      ["SIGINT", 130],
      ["SIGTERM", 143],
    ] as const)(
      "finishes the cleanup and still fails on %s during a successful cleanup",
      async (signal, expected) => {
        const { code, calls, stdout, stderr, leftovers } = await interruptRun(
          signal,
          0,
          "cleanup",
        );
        expect(code, stderr).toBe(expected);
        for (const step of steps.filter((step) => step !== "setup:local"))
          expect(calls).toContain(`pnpm ${step}`);
        // The cleanup never received the signal and ran to the end.
        expect(calls.at(-2)).toMatch(/^docker compose down --volumes /);
        expect(calls.at(-1)).toBe("docker finished");
        expect(leftovers).toEqual([]);
        expect(stderr).toContain(
          `FAIL: verify:all: interrupted by ${signal} during cleanup`,
        );
        expect(stdout).not.toContain("PASS: verify:all");
      },
      30_000,
    );

    it("fails when the cleanup after a signal fails", async () => {
      const { code, stderr } = await interruptRun("SIGINT", 1);
      expect(code).toBe(130);
      expect(stderr).toMatch(
        /FAIL: verify:all: cleanup of Compose project craftlayer-verify-all-\S+ exited 1/,
      );
    }, 30_000);
  },
);
