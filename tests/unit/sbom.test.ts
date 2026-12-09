import { describe, expect, it } from "vitest";
import {
  buildSbom,
  checkSbom,
  npmPurl,
  type PnpmProject,
  pnpmCommands,
  type SbomComponent,
} from "../../scripts/lib/sbom.mjs";

// REV-10 (SBOM part): `pnpm sbom:prod` turns pnpm's resolved production graph into a
// CycloneDX inventory and refuses to write an empty or incomplete one.

const root = { name: "craftlayer", version: "0.0.0" };
const registry = (name: string, version: string) =>
  `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`;

const projects: PnpmProject[] = [
  { name: "craftlayer", version: "0.0.0", path: "/repo", private: true },
  {
    name: "@craftlayer/api",
    version: "0.0.0",
    path: "/repo/apps/api",
    dependencies: {
      "@craftlayer/contracts": {
        version: "link:../../packages/contracts",
        path: "/repo/packages/contracts",
      },
      fastify: {
        version: "5.0.0",
        resolved: registry("fastify", "5.0.0"),
        dependencies: {
          "@fastify/ajv-compiler": {
            version: "4.0.0",
            resolved: registry("@fastify/ajv-compiler", "4.0.0"),
            dependencies: {
              ajv: { version: "8.20.0", resolved: registry("ajv", "8.20.0") },
            },
          },
        },
      },
    },
  },
  {
    name: "@craftlayer/contracts",
    version: "0.0.0",
    path: "/repo/packages/contracts",
    dependencies: {
      zod: { version: "4.1.0", resolved: registry("zod", "4.1.0") },
      ajv: { version: "6.15.0", resolved: registry("ajv", "6.15.0") },
    },
  },
  {
    name: "@craftlayer/ai-player",
    version: "0.0.0",
    path: "/repo/apps/ai-player",
    dependencies: {
      mineflayer: {
        version: "4.39.0",
        resolved:
          "https://codeload.github.com/PrismarineJS/mineflayer/tar.gz/5a252e6",
      },
      // Seen again through a second workspace package: one component, one walk.
      fastify: {
        version: "5.0.0",
        resolved: registry("fastify", "5.0.0"),
        dependencies: {
          "@fastify/ajv-compiler": {
            version: "4.0.0",
            resolved: registry("@fastify/ajv-compiler", "4.0.0"),
            dependencies: {
              ajv: { version: "8.20.0", resolved: registry("ajv", "8.20.0") },
            },
          },
        },
      },
    },
  },
];
const licenses = {
  MIT: [
    { name: "fastify", versions: ["5.0.0"], license: "MIT" },
    { name: "ajv", versions: ["6.15.0", "8.20.0"], license: "MIT" },
    { name: "mineflayer", versions: ["4.39.0"], license: "MIT" },
    { name: "zod", versions: ["4.1.0"], license: "MIT" },
  ],
  "(MIT OR Apache-2.0)": [
    {
      name: "@fastify/ajv-compiler",
      versions: ["4.0.0"],
      license: "(MIT OR Apache-2.0)",
    },
  ],
};

const withoutPurl = (component: SbomComponent): SbomComponent => {
  const copy = { ...component };
  delete copy.purl;
  return copy;
};

describe("sbom:prod", () => {
  it("asks pnpm for the production graph only", () => {
    expect(pnpmCommands.list).toContain("--prod");
    expect(pnpmCommands.list).toContain("--recursive");
    expect(pnpmCommands.list).not.toContain("--dev");
    expect(pnpmCommands.licenses).toContain("--prod");
    expect(pnpmCommands.licenses).toContain("--recursive");
  });

  it("builds package URLs, encoding scopes and non-registry sources", () => {
    expect(npmPurl("zod", "4.1.0", registry("zod", "4.1.0"))).toBe(
      "pkg:npm/zod@4.1.0",
    );
    expect(npmPurl("@fastify/ajv-compiler", "4.0.0")).toBe(
      "pkg:npm/%40fastify/ajv-compiler@4.0.0",
    );
    expect(npmPurl("pkg", "1.0.0+build.1")).toBe("pkg:npm/pkg@1.0.0%2Bbuild.1");
    expect(npmPurl("mineflayer", "4.39.0", "https://example.test/a.tgz")).toBe(
      "pkg:npm/mineflayer@4.39.0?download_url=https%3A%2F%2Fexample.test%2Fa.tgz",
    );
  });

  it("lists each third-party name@version once with licence and source", () => {
    const bom = buildSbom({ root, projects, licenses });
    expect(bom.bomFormat).toBe("CycloneDX");
    expect(bom.specVersion).toBe("1.6");
    expect(bom.metadata.component).toMatchObject({
      type: "application",
      "bom-ref": "workspace:craftlayer",
      name: "craftlayer",
    });
    const thirdParty = bom.components.filter((c) => c.purl);
    expect(thirdParty.map((c) => c["bom-ref"])).toEqual([
      "pkg:npm/%40fastify/ajv-compiler@4.0.0",
      "pkg:npm/ajv@6.15.0",
      "pkg:npm/ajv@8.20.0",
      "pkg:npm/fastify@5.0.0",
      "pkg:npm/mineflayer@4.39.0?download_url=https%3A%2F%2Fcodeload.github.com%2FPrismarineJS%2Fmineflayer%2Ftar.gz%2F5a252e6",
      "pkg:npm/zod@4.1.0",
    ]);
    const compiler = thirdParty[0];
    expect(compiler?.licenses).toEqual([
      { license: { name: "(MIT OR Apache-2.0)" } },
    ]);
    expect(compiler?.externalReferences).toEqual([
      {
        type: "distribution",
        url: registry("@fastify/ajv-compiler", "4.0.0"),
      },
    ]);
    // Workspace packages are components without a purl, never third-party entries.
    expect(
      bom.components.filter((c) => !c.purl).map((c) => c["bom-ref"]),
    ).toEqual([
      "workspace:@craftlayer/ai-player",
      "workspace:@craftlayer/api",
      "workspace:@craftlayer/contracts",
    ]);
  });

  it("records the dependency graph through workspace links", () => {
    const bom = buildSbom({ root, projects, licenses });
    const graph = new Map(bom.dependencies.map((d) => [d.ref, d.dependsOn]));
    expect(graph.get("workspace:craftlayer")).toEqual([
      "workspace:@craftlayer/ai-player",
      "workspace:@craftlayer/api",
      "workspace:@craftlayer/contracts",
    ]);
    expect(graph.get("workspace:@craftlayer/api")).toEqual([
      "pkg:npm/fastify@5.0.0",
      "workspace:@craftlayer/contracts",
    ]);
    expect(graph.get("pkg:npm/%40fastify/ajv-compiler@4.0.0")).toEqual([
      "pkg:npm/ajv@8.20.0",
    ]);
    expect(graph.get("pkg:npm/zod@4.1.0")).toEqual([]);
    expect(checkSbom(bom)).toEqual({
      problems: [],
      componentCount: 6,
      withoutLicence: [],
    });
  });

  it("is deterministic for the same input", () => {
    const first = JSON.stringify(buildSbom({ root, projects, licenses }));
    const second = JSON.stringify(
      buildSbom({ root, projects: [...projects].reverse(), licenses }),
    );
    expect(second).toBe(first);
    expect(first).not.toMatch(/timestamp|serialNumber/);
  });

  it("reports packages without a declared licence and omits unknown ones", () => {
    const bom = buildSbom({
      root,
      projects,
      licenses: {
        ...licenses,
        MIT: licenses.MIT.filter((entry) => entry.name !== "zod"),
        Unknown: [
          { name: "mineflayer", versions: ["4.39.0"], license: "Unknown" },
        ],
      },
    });
    const result = checkSbom(bom);
    expect(result.problems).toEqual([]);
    expect(result.withoutLicence).toEqual([
      "pkg:npm/mineflayer@4.39.0?download_url=https%3A%2F%2Fcodeload.github.com%2FPrismarineJS%2Fmineflayer%2Ftar.gz%2F5a252e6",
      "pkg:npm/zod@4.1.0",
    ]);
  });

  it("refuses an empty inventory", () => {
    const bom = buildSbom({
      root,
      projects: [{ name: "craftlayer", path: "/repo" }],
      licenses: {},
    });
    expect(checkSbom(bom).problems).toEqual([
      "no third-party production components were found",
    ]);
  });

  it("refuses components without a version or purl and dangling graph refs", () => {
    const bom = buildSbom({ root, projects, licenses });
    const broken = {
      ...bom,
      components: bom.components.map((c) =>
        c.name === "zod"
          ? { ...c, version: "" }
          : c.name === "fastify"
            ? withoutPurl(c)
            : c,
      ),
      dependencies: [
        ...bom.dependencies,
        { ref: "pkg:npm/ghost@1.0.0", dependsOn: [] },
      ],
    };
    expect(checkSbom(broken).problems).toEqual([
      "pkg:npm/fastify@5.0.0: missing purl",
      "pkg:npm/zod@4.1.0: missing version",
      "dependency graph names unknown component pkg:npm/ghost@1.0.0",
    ]);
  });
});
