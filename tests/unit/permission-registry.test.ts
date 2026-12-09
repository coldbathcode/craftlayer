import { describe, expect, it } from "vitest";
import {
  type MigrationFile,
  parsePermissionSeeds,
  permissionRegistryDrift,
  readMigrations,
} from "../support/permission-seeds.js";

// RV-07: SQL migrations and packages/core/src/permissions.ts both name every
// permission. This runs without a database; the integration suite repeats the
// comparison against the migrated tables.
const migrations = readMigrations();
const replace = (file: string, from: string, to: string): MigrationFile[] =>
  migrations.map((m) => {
    if (m.name !== file) return m;
    expect(m.sql).toContain(from);
    return { name: m.name, sql: m.sql.replace(from, to) };
  });
const add = (name: string, sql: string): MigrationFile[] => [
  ...migrations,
  { name, sql },
];

describe("permission registry parity with SQL migration seeds", () => {
  it("seeds exactly the TypeScript permissions and built-in role grants", () => {
    const seeds = parsePermissionSeeds(migrations);
    expect(seeds.permissions.length).toBeGreaterThan(40);
    expect(seeds.rolePermissions.length).toBeGreaterThan(80);
    expect(seeds.referenced.length).toBeGreaterThan(seeds.permissions.length);
    expect(permissionRegistryDrift(seeds)).toEqual([]);
  });

  it("fails when a migration seeds a permission TypeScript does not know", () => {
    const seeds = parsePermissionSeeds(
      add(
        "9999_extra.sql",
        "INSERT INTO permissions(id) VALUES ('server:delete') ON CONFLICT DO NOTHING;",
      ),
    );
    expect(permissionRegistryDrift(seeds)).toEqual([
      "permission server:delete is seeded in SQL but not in TypeScript",
      "9999_extra.sql references unknown permission server:delete",
    ]);
  });

  it("fails when a TypeScript permission is never seeded", () => {
    const seeds = parsePermissionSeeds(
      replace(
        "0039_ai_player_permission.sql",
        "INSERT INTO permissions(id) VALUES ('ai_player:manage') ON CONFLICT DO NOTHING;",
        "",
      ),
    );
    expect(permissionRegistryDrift(seeds)).toContain(
      "permission ai_player:manage is in TypeScript but not seeded in SQL",
    );
  });

  it("fails on a mistyped role grant in a VALUES seed", () => {
    const seeds = parsePermissionSeeds(
      replace(
        "0029_backup_records.sql",
        "('viewer','backup:read')",
        "('viewer','backup:raed')",
      ),
    );
    expect(permissionRegistryDrift(seeds)).toEqual([
      "role grant viewer|backup:read is in TypeScript but not seeded in SQL",
      "role grant viewer|backup:raed is seeded in SQL but not in TypeScript",
    ]);
  });

  it("fails on a grant to an unknown role in an unnest seed", () => {
    const seeds = parsePermissionSeeds(
      add(
        "9999_extra.sql",
        "INSERT INTO built_in_role_permissions(role_name,permission) SELECT 'opertor',p FROM unnest(ARRAY['node:read']) p;",
      ),
    );
    expect(permissionRegistryDrift(seeds)).toEqual([
      "role grant opertor|node:read is seeded in SQL but not in TypeScript",
      "role opertor is seeded in SQL but is not a known role name",
    ]);
  });

  it("fails on a mistyped permission in a trigger or upgrade list", () => {
    const seeds = parsePermissionSeeds(
      replace(
        "0042_narrow_child_grants.sql",
        "'preset:launch'",
        "'preset:lanuch'",
      ),
    );
    expect(permissionRegistryDrift(seeds)).toEqual([
      "0042_narrow_child_grants.sql references unknown permission preset:lanuch",
    ]);
  });

  it("refuses seed statements it cannot parse instead of ignoring them", () => {
    expect(() =>
      parsePermissionSeeds(
        add(
          "9999_extra.sql",
          "INSERT INTO built_in_role_permissions SELECT * FROM staging;",
        ),
      ),
    ).toThrow(/9999_extra\.sql: unrecognised permission seed statement/);
    expect(() =>
      parsePermissionSeeds(
        add(
          "9999_extra.sql",
          "INSERT INTO built_in_role_permissions(role_name,permission) SELECT role,p FROM staging;",
        ),
      ),
    ).toThrow(/unrecognised built-in role seed/);
    expect(() =>
      parsePermissionSeeds(
        add(
          "9999_extra.sql",
          "DELETE FROM built_in_role_permissions WHERE role_name='child';",
        ),
      ),
    ).toThrow(/removes or rewrites permission seeds/);
  });
});
