import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
