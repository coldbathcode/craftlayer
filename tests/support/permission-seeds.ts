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

// Building blocks for the seed grammar. A literal is a plain '...' string with
// no doubled quote or E/U& prefix; anything else fails to match and is refused.
const lit = "'[^']*'";
const sep = String.raw`\s*,\s*`;
const list = (item: string) => `${item}(?:${sep}${item})*`;
const idTuple = String.raw`\(\s*${lit}\s*\)`;
const pairTuple = String.raw`\(\s*${lit}${sep}${lit}\s*\)`;
const onConflict = String.raw`(?:\s*ON\s+CONFLICT\s+DO\s+NOTHING)?`;
const insertRoleGrant = String.raw`INSERT\s+INTO\s+built_in_role_permissions\s*\(\s*role_name${sep}permission\s*\)\s*`;
// Each pattern must match a whole statement (up to its semicolon), so a
// trailing UNION, WHERE, RETURNING or expression tuple cannot hide a row.
const permissionValues = new RegExp(
  String.raw`^INSERT\s+INTO\s+permissions\s*\(\s*id\s*\)\s*VALUES\s*(${list(idTuple)})${onConflict}\s*$`,
  "i",
);
const roleGrantValues = new RegExp(
  `^${insertRoleGrant}VALUES\\s*(${list(pairTuple)})${onConflict}\\s*$`,
  "i",
);
const roleGrantUnnest = new RegExp(
  `^${insertRoleGrant}SELECT\\s+(${lit})${sep}(\\w+)\\s+FROM\\s+unnest\\s*\\(\\s*ARRAY\\s*\\[\\s*(${list(lit)})\\s*\\]\\s*\\)\\s*(?:AS\\s+)?\\2${onConflict}\\s*$`,
  "i",
);
// Detection is deliberately looser than the seed patterns: it finds any
// reference to a registry table after a write keyword, whatever whitespace or
// comments separate the words, through ONLY, an opening parenthesis, quoting
// or a schema qualifier. The strict patterns then accept only the plain seed
// shapes, so every other spelling throws instead of escaping the check.
const gap = String.raw`(?:\s|--[^\n]*(?:\n|$)|/\*[\s\S]*?\*/)`;
const registryTable = String.raw`(?:ONLY${gap}+)?(?:\(${gap}*)?(?:(?:\w+|"[^"]*")${gap}*\.${gap}*)*"?(?:built_in_role_permissions|permissions)\b`;
const registryInsert = new RegExp(
  String.raw`\bINSERT${gap}+INTO${gap}*${registryTable}`,
  "gi",
);
const registryRewrite = new RegExp(
  String.raw`\b(?:(?:DELETE${gap}+FROM|UPDATE|MERGE${gap}+INTO|COPY)${gap}*${registryTable}|TRUNCATE\b[^;]*\b(?:built_in_role_permissions|permissions)\b)`,
  "i",
);
// Unicode-escaped identifiers and strings (U&"...", U&'...') could spell a
// registry table or permission the patterns above cannot see.
const unicodeEscape = /\bU&["']/i;

/** Extracts the permission seeds from migrations in order. Every statement that
 * writes the registry tables must match one of the seed patterns above in full;
 * anything else throws, so a new seeding style, an expression or a trailing
 * clause cannot silently escape the parity check. */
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
    if (unicodeEscape.test(sql))
      fail("uses U& unicode escapes; extend the parity parser");
    if (registryRewrite.test(sql))
      fail("removes or rewrites permission seeds; extend the parity parser");
    for (const write of sql.matchAll(registryInsert)) {
      const end = sql.indexOf(";", write.index);
      const statement = sql
        .slice(write.index, end < 0 ? undefined : end)
        .trim();
      const ids = permissionValues.exec(statement);
      if (ids) {
        for (const id of literals(ids[1] ?? "")) permissions.add(id);
        continue;
      }
      const values = roleGrantValues.exec(statement);
      if (values) {
        for (const [, role = "", permission = ""] of (values[1] ?? "").matchAll(
          /\(\s*'([^']*)'\s*,\s*'([^']*)'\s*\)/g,
        ))
          pairs.set(`${role}|${permission}`, [role, permission]);
        continue;
      }
      const unnest = roleGrantUnnest.exec(statement);
      if (unnest) {
        const [role = ""] = literals(unnest[1] ?? "");
        for (const permission of literals(unnest[3] ?? ""))
          pairs.set(`${role}|${permission}`, [role, permission]);
        continue;
      }
      if (new RegExp(`^${insertRoleGrant}`, "i").test(statement))
        fail(`unrecognised built-in role seed: ${statement}`);
      fail(
        `unrecognised permission seed statement; extend the parity parser: ${statement}`,
      );
    }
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
