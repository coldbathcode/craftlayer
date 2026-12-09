import { readdirSync, readFileSync } from "node:fs";
import {
  instancePermissions,
  organizationPermissions,
  roleNames,
  rolePermissions,
} from "../../packages/core/src/index.js";

/** Permission identifiers and built-in role pairs as seeded by SQL. */
export interface PermissionSeeds {
  permissions: readonly string[];
  rolePermissions: readonly (readonly [role: string, permission: string])[];
  /** Permission-shaped literals (`area:action`) on lines that mention a
   * permission, e.g. grant checks in triggers or `IN (...)` upgrade lists. */
  referenced: readonly { file: string; permission: string }[];
}

export interface MigrationFile {
  name: string;
  sql: string;
}

const migrationsDir = new URL("../../packages/db/migrations/", import.meta.url);

export function readMigrations(): MigrationFile[] {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({
      name,
      sql: readFileSync(new URL(name, migrationsDir), "utf8"),
    }));
}

const literals = (text: string) =>
  [...text.matchAll(/'([^']*)'/g)].map((m) => m[1] ?? "");

/** Extracts the permission seeds from migrations in order. Any statement that
 * writes the registry tables in a form this parser does not understand throws,
 * so a new seeding style cannot silently escape the parity check. */
export function parsePermissionSeeds(
  files: readonly MigrationFile[],
): PermissionSeeds {
  const permissions = new Set<string>();
  const pairs = new Map<string, readonly [string, string]>();
  const referenced: { file: string; permission: string }[] = [];
  for (const { name, sql } of files) {
    const fail = (why: string): never => {
      throw new Error(`${name}: ${why}`);
    };
    if (
      /\b(?:DELETE\s+FROM|UPDATE|TRUNCATE(?:\s+TABLE)?)\s+(?:built_in_role_permissions|permissions)\b/i.test(
        sql,
      )
    )
      fail("removes or rewrites permission seeds; extend the parity parser");
    const writes = sql.match(
      /\bINSERT\s+INTO\s+(?:built_in_role_permissions|permissions)\b/gi,
    );
    let understood = 0;
    for (const m of sql.matchAll(
      /\bINSERT\s+INTO\s+permissions\s*\(\s*id\s*\)\s*VALUES([^;]*);/gi,
    )) {
      understood++;
      for (const id of literals(m[1] ?? "")) permissions.add(id);
    }
    for (const m of sql.matchAll(
      /\bINSERT\s+INTO\s+built_in_role_permissions\s*\(\s*role_name\s*,\s*permission\s*\)\s*([^;]*);/gi,
    )) {
      understood++;
      const body = m[1] ?? "";
      if (/^VALUES\b/i.test(body)) {
        const tuples = [
          ...body.matchAll(/\(\s*'([^']*)'\s*,\s*'([^']*)'\s*\)/g),
        ];
        if (!tuples.length) fail("built-in role VALUES without literal pairs");
        for (const [, role = "", permission = ""] of tuples)
          pairs.set(`${role}|${permission}`, [role, permission]);
        continue;
      }
      const select =
        /^SELECT\s+'([^']*)'\s*,\s*(\w+)\s+FROM\s+unnest\s*\(\s*ARRAY\s*\[([^\]]*)\]\s*\)\s+\2\b/i.exec(
          body,
        );
      if (!select) fail(`unrecognised built-in role seed: ${body.trim()}`);
      const [, role = "", , list = ""] = select ?? [];
      for (const permission of literals(list))
        pairs.set(`${role}|${permission}`, [role, permission]);
    }
    if ((writes?.length ?? 0) !== understood)
      fail("unrecognised permission seed statement; extend the parity parser");
    for (const line of sql.split("\n"))
      if (/permission/i.test(line))
        for (const literal of literals(line))
          if (/^[a-z_]+:[a-z_]+$/.test(literal))
            referenced.push({ file: name, permission: literal });
  }
  return {
    permissions: [...permissions],
    rolePermissions: [...pairs.values()],
    referenced,
  };
}

const sorted = (values: Iterable<string>) => [...new Set(values)].sort();
const missing = (want: readonly string[], have: readonly string[]) =>
  want.filter((x) => !have.includes(x));

/** Lists every disagreement between SQL seeds and the TypeScript registry in
 * `@craftlayer/core`. An empty list means they agree exactly. */
export function permissionRegistryDrift(seeds: {
  permissions: Iterable<string>;
  rolePermissions: Iterable<readonly [string, string]>;
  referenced?: Iterable<{ file: string; permission: string }>;
}): string[] {
  const drift: string[] = [];
  const tsPermissions = sorted([
    ...organizationPermissions,
    ...instancePermissions,
  ]);
  const sqlPermissions = sorted(seeds.permissions);
  for (const p of missing(tsPermissions, sqlPermissions))
    drift.push(`permission ${p} is in TypeScript but not seeded in SQL`);
  for (const p of missing(sqlPermissions, tsPermissions))
    drift.push(`permission ${p} is seeded in SQL but not in TypeScript`);
  const tsPairs = sorted(
    Object.entries(rolePermissions).flatMap(([role, values]) =>
      values.map((p) => `${role}|${p}`),
    ),
  );
  const sqlPairs = sorted(
    [...seeds.rolePermissions].map(([role, p]) => `${role}|${p}`),
  );
  for (const pair of missing(tsPairs, sqlPairs))
    drift.push(`role grant ${pair} is in TypeScript but not seeded in SQL`);
  for (const pair of missing(sqlPairs, tsPairs))
    drift.push(`role grant ${pair} is seeded in SQL but not in TypeScript`);
  const sqlRoles = sorted(
    [...seeds.rolePermissions].map(([role]) => role as string),
  );
  for (const role of missing(sqlRoles, roleNames))
    drift.push(`role ${role} is seeded in SQL but is not a known role name`);
  for (const { file, permission } of seeds.referenced ?? [])
    if (!tsPermissions.includes(permission))
      drift.push(`${file} references unknown permission ${permission}`);
  return drift;
}
