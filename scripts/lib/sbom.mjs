// Logic behind `pnpm sbom:prod` (scripts/sbom-prod.mjs): turns pnpm's own view of the
// production dependency graph into a CycloneDX 1.6 JSON document. Kept free of process
// side effects so tests/unit/sbom.test.ts can drive it with fixtures.

const DEFAULT_REGISTRY = "https://registry.npmjs.org/";

/**
 * The pnpm commands whose JSON output feeds buildSbom. `--prod` keeps development
 * tools (test runners, linters, compilers) out of the inventory.
 */
export const pnpmCommands = {
  list: ["list", "--recursive", "--prod", "--json", "--depth", "Infinity"],
  licenses: ["licenses", "list", "--recursive", "--prod", "--json"],
};

/** Package URL for an npm package: `@scope/name` becomes `%40scope/name`. */
export function npmPurl(name, version, resolved) {
  const encodedName = name.startsWith("@")
    ? `%40${name.slice(1).split("/").map(encodeURIComponent).join("/")}`
    : encodeURIComponent(name);
  const base = `pkg:npm/${encodedName}@${encodeURIComponent(version)}`;
  if (resolved && !resolved.startsWith(DEFAULT_REGISTRY)) {
    return `${base}?download_url=${encodeURIComponent(resolved)}`;
  }
  return base;
}

/** Maps `name@version` to the licence pnpm reports from the package manifest. */
export function licenceIndex(licensesOutput) {
  const index = new Map();
  for (const [licence, packages] of Object.entries(licensesOutput ?? {})) {
    for (const entry of packages) {
      for (const version of entry.versions ?? []) {
        index.set(`${entry.name}@${version}`, entry.license ?? licence);
      }
    }
  }
  return index;
}

function isWorkspaceLink(version) {
  return typeof version === "string" && version.startsWith("link:");
}

/**
 * Direct children of a project or package in `pnpm list --json` output. pnpm puts
 * optional dependencies in their own field, also with `--prod`.
 */
function childrenOf(owner) {
  return [
    ...Object.entries(owner.dependencies ?? {}),
    ...Object.entries(owner.optionalDependencies ?? {}),
  ];
}

function workspaceRef(name) {
  return `workspace:${name}`;
}

/**
 * Builds the SBOM. `projects` is the output of `pnpm list --recursive --prod --json`,
 * `licenses` the output of `pnpm licenses list --recursive --prod --json`, and
 * `root` the repository's root package.json.
 */
export function buildSbom({ root, projects, licenses }) {
  const licenceOf = licenceIndex(licenses);
  const workspaceByPath = new Map(
    projects.map((project) => [project.path, project]),
  );
  const thirdParty = new Map();
  const edges = new Map();
  const rootRef = workspaceRef(root.name);

  const addEdge = (from, to) => {
    if (!edges.has(from)) edges.set(from, new Set());
    if (to) edges.get(from).add(to);
  };

  const refFor = (name, dependency) => {
    if (isWorkspaceLink(dependency.version)) {
      const target = workspaceByPath.get(dependency.path);
      return workspaceRef(target?.name ?? name);
    }
    return npmPurl(name, dependency.version, dependency.resolved);
  };

  // Installed locations already walked. pnpm gives one location per resolution,
  // including its peer variant, so two variants of the same name@version are both
  // walked and their outgoing edges are unioned on the one component.
  const walkedPaths = new Set();

  const walk = (parentRef, owner) => {
    for (const [key, dependency] of childrenOf(owner)) {
      // For an npm alias (`"alias": "npm:real@1"`) the map key is the alias and
      // `from` is the real package name; the inventory records the real package.
      const name = dependency.from ?? key;
      const ref = refFor(name, dependency);
      addEdge(parentRef, ref);
      // Workspace packages are walked from their own top-level entry.
      if (isWorkspaceLink(dependency.version)) continue;
      if (!thirdParty.has(ref)) {
        const component = {
          type: "library",
          "bom-ref": ref,
          name,
          version: dependency.version,
          purl: ref,
        };
        const licence = licenceOf.get(`${name}@${dependency.version}`);
        if (licence && licence.toLowerCase() !== "unknown") {
          component.licenses = [{ license: { name: licence } }];
        }
        if (dependency.resolved) {
          component.externalReferences = [
            { type: "distribution", url: dependency.resolved },
          ];
        }
        thirdParty.set(ref, component);
      }
      addEdge(ref);
      // Packages pnpm did not install (other platforms' optional binaries) have no
      // path; their subtrees are small and are walked wherever they appear.
      if (dependency.path) {
        if (walkedPaths.has(dependency.path)) continue;
        walkedPaths.add(dependency.path);
      }
      walk(ref, dependency);
    }
  };

  const workspaceComponents = [];
  for (const project of projects) {
    const ref = workspaceRef(project.name);
    addEdge(ref);
    if (project.name !== root.name) {
      workspaceComponents.push({
        type: "library",
        "bom-ref": ref,
        name: project.name,
        version: project.version ?? "0.0.0",
      });
      addEdge(rootRef, ref);
    }
    walk(ref, project);
  }

  const byRef = (a, b) =>
    a["bom-ref"] < b["bom-ref"] ? -1 : a["bom-ref"] > b["bom-ref"] ? 1 : 0;
  const components = [
    ...workspaceComponents.sort(byRef),
    ...[...thirdParty.values()].sort(byRef),
  ];
  const dependencies = [...edges.entries()]
    .map(([ref, dependsOn]) => ({ ref, dependsOn: [...dependsOn].sort() }))
    .sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));

  return {
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    version: 1,
    metadata: {
      tools: {
        components: [
          { type: "application", name: "craftlayer sbom:prod (pnpm list)" },
        ],
      },
      component: {
        type: "application",
        "bom-ref": rootRef,
        name: root.name,
        version: root.version ?? "0.0.0",
      },
    },
    components,
    dependencies,
  };
}

/**
 * Returns the problems that make the SBOM unfit to publish, and summary counts.
 * An empty problem list means the document may be written.
 */
export function checkSbom(bom) {
  const problems = [];
  const thirdParty = bom.components.filter(
    (component) => component.purl !== undefined,
  );
  if (thirdParty.length === 0) {
    problems.push("no third-party production components were found");
  }
  for (const component of bom.components) {
    const label =
      component["bom-ref"] ?? component.name ?? "(unnamed component)";
    if (!component.name) problems.push(`${label}: missing name`);
    if (!component.version) problems.push(`${label}: missing version`);
    if (!component["bom-ref"]?.startsWith("workspace:") && !component.purl) {
      problems.push(`${label}: missing purl`);
    }
  }
  const refs = new Set([
    bom.metadata.component["bom-ref"],
    ...bom.components.map((c) => c["bom-ref"]),
  ]);
  for (const { ref, dependsOn } of bom.dependencies) {
    for (const target of [ref, ...dependsOn]) {
      if (!refs.has(target))
        problems.push(`dependency graph names unknown component ${target}`);
    }
  }
  return {
    problems: [...new Set(problems)],
    componentCount: thirdParty.length,
    withoutLicence: thirdParty
      .filter((component) => !component.licenses)
      .map((c) => c["bom-ref"]),
  };
}
