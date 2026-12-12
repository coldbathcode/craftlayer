// `pnpm sbom:prod`: writes a CycloneDX 1.6 JSON inventory of every third-party package
// in the production dependency graph of the workspace (REV-10), from pnpm's own
// resolved view (`pnpm list` and `pnpm licenses list`, both `--prod`). Development
// tools are left out. Needs an installed checkout (`pnpm install --frozen-lockfile`).
// Fails without writing when the inventory is empty or incomplete.
// Usage: pnpm sbom:prod [--out <file>]   (default sbom/craftlayer-prod.cdx.json)
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { buildSbom, checkSbom, pnpmCommands } from "./lib/sbom.mjs";

const root = resolve(import.meta.dirname, "..");
const outIndex = process.argv.indexOf("--out");
const out = resolve(
  root,
  outIndex === -1
    ? "sbom/craftlayer-prod.cdx.json"
    : process.argv[outIndex + 1],
);

const pnpmJson = (args) =>
  JSON.parse(
    execFileSync("pnpm", args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "inherit"],
    }),
  );

const bom = buildSbom({
  root: JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")),
  projects: pnpmJson(pnpmCommands.list),
  licenses: pnpmJson(pnpmCommands.licenses),
});
const { problems, componentCount, withoutLicence } = checkSbom(bom);
if (problems.length > 0) {
  console.error(`SBOM not written: ${problems.length} problem(s)`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(bom, null, 2)}\n`);
console.log(`Wrote ${out}`);
console.log(`${componentCount} third-party production components`);
console.log(`${withoutLicence.length} without a declared licence`);
for (const ref of withoutLicence) console.log(`- ${ref}`);
