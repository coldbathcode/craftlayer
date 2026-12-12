// Types for sbom.mjs, used by tests/unit/sbom.test.ts.
export interface PnpmDependency {
  from?: string;
  version: string;
  resolved?: string;
  path?: string;
  dependencies?: Record<string, PnpmDependency>;
  optionalDependencies?: Record<string, PnpmDependency>;
}
export interface PnpmProject {
  name: string;
  version?: string;
  path: string;
  private?: boolean;
  dependencies?: Record<string, PnpmDependency>;
  optionalDependencies?: Record<string, PnpmDependency>;
}
export type PnpmLicenses = Record<
  string,
  { name: string; versions: string[]; license?: string }[]
>;
export interface SbomComponent {
  type: string;
  "bom-ref": string;
  name: string;
  version: string;
  purl?: string;
  licenses?: { license: { name: string } }[];
  externalReferences?: { type: string; url: string }[];
}
export interface Sbom {
  bomFormat: "CycloneDX";
  specVersion: "1.6";
  version: number;
  metadata: {
    tools: { components: { type: string; name: string }[] };
    component: SbomComponent;
  };
  components: SbomComponent[];
  dependencies: { ref: string; dependsOn: string[] }[];
}
export declare const pnpmCommands: { list: string[]; licenses: string[] };
export declare function npmPurl(
  name: string,
  version: string,
  resolved?: string,
): string;
export declare function licenceIndex(
  licensesOutput: PnpmLicenses | undefined,
): Map<string, string>;
export declare function buildSbom(input: {
  root: { name: string; version?: string };
  projects: PnpmProject[];
  licenses: PnpmLicenses;
}): Sbom;
export declare function checkSbom(bom: Sbom): {
  problems: string[];
  componentCount: number;
  withoutLicence: string[];
};
