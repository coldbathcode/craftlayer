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

  // Agent review on PR #12: a literal tuple next to an expression tuple used to
  // pass, so PostgreSQL would grant child node:deploy while the check saw [].
  it("refuses a hidden grant in a mixed literal/expression VALUES list", () => {
    const hidden =
      "INSERT INTO built_in_role_permissions(role_name,permission) VALUES ('viewer','backup:read'), ('child', concat('node', chr(58), 'deploy')) ON CONFLICT DO NOTHING;";
    expect(() => parsePermissionSeeds(add("9999_extra.sql", hidden))).toThrow(
      /9999_extra\.sql: unrecognised built-in role seed: .*concat\('node'/,
    );
    // The same statement inside an existing migration is refused too.
    expect(() =>
      parsePermissionSeeds(
        replace(
          "0029_backup_records.sql",
          "('operator','backup:read'),('viewer','backup:read')",
          "('operator','backup:read'),('viewer','backup:read'),('child','node:'||'deploy')",
        ),
      ),
    ).toThrow(/0029_backup_records\.sql: unrecognised built-in role seed/);
  });

  it.each([
    [
      "an expression in an unnest array",
      "INSERT INTO built_in_role_permissions(role_name,permission) SELECT 'child',p FROM unnest(ARRAY['mission:read', 'node:'||'deploy']) p;",
      /unrecognised built-in role seed/,
    ],
    [
      "a UNION after an unnest seed",
      "INSERT INTO built_in_role_permissions(role_name,permission) SELECT 'viewer',p FROM unnest(ARRAY['backup:read']) p UNION SELECT 'child','node:deploy';",
      /unrecognised built-in role seed/,
    ],
    [
      "a role expression in an unnest seed",
      "INSERT INTO built_in_role_permissions(role_name,permission) SELECT 'chi'||'ld',p FROM unnest(ARRAY['node:deploy']) p;",
      /unrecognised built-in role seed/,
    ],
    [
      "a trailing clause after a VALUES seed",
      "INSERT INTO built_in_role_permissions(role_name,permission) VALUES ('viewer','backup:read') ON CONFLICT (role_name,permission) DO UPDATE SET role_name='child';",
      /unrecognised built-in role seed/,
    ],
    [
      "an escaped literal in a VALUES seed",
      "INSERT INTO built_in_role_permissions(role_name,permission) VALUES ('viewer','backup:read'),(E'child','node:deploy');",
      /unrecognised built-in role seed/,
    ],
    [
      "an expression in a permission seed",
      "INSERT INTO permissions(id) VALUES ('backup:read'),(concat('server', ':delete'));",
      /unrecognised permission seed statement.*concat/,
    ],
    [
      "reversed columns",
      "INSERT INTO built_in_role_permissions(permission,role_name) VALUES ('node:deploy','child');",
      /unrecognised permission seed statement/,
    ],
    [
      "a schema-qualified table",
      "INSERT INTO public.built_in_role_permissions(role_name,permission) VALUES ('child','node:deploy');",
      /unrecognised permission seed statement/,
    ],
    [
      "a quoted table name",
      "INSERT INTO \"built_in_role_permissions\"(role_name,permission) VALUES ('child','node:deploy');",
      /unrecognised permission seed statement/,
    ],
    [
      "a data-modifying CTE",
      "WITH g AS (INSERT INTO built_in_role_permissions(role_name,permission) VALUES ('child','node:deploy') RETURNING 1) SELECT 1;",
      /unrecognised built-in role seed/,
    ],
    [
      "a COPY into the grants table",
      "COPY built_in_role_permissions FROM '/tmp/grants.csv';",
      /removes or rewrites permission seeds/,
    ],
    [
      "a MERGE into the grants table",
      "MERGE INTO built_in_role_permissions t USING staging s ON false WHEN NOT MATCHED THEN INSERT VALUES (s.role_name, s.permission);",
      /removes or rewrites permission seeds/,
    ],
    [
      "an UPDATE ONLY of the permissions table",
      "UPDATE ONLY permissions SET id='node:deploy' WHERE id='mission:read';",
      /removes or rewrites permission seeds/,
    ],
    [
      "a TRUNCATE listing the grants table second",
      "TRUNCATE TABLE staging, built_in_role_permissions;",
      /removes or rewrites permission seeds/,
    ],
    // Agent review round 2 on PR #12: these spellings of the target table
    // used to skip detection entirely, so the grant was silently ignored.
    [
      "INSERT INTO ONLY",
      "INSERT INTO ONLY built_in_role_permissions(role_name,permission) VALUES ('child','node:deploy') ON CONFLICT DO NOTHING;",
      /unrecognised permission seed statement.*ONLY/,
    ],
    [
      "INSERT INTO ONLY with a schema and quotes",
      'INSERT INTO ONLY "public"."permissions"(id) VALUES (\'server:delete\');',
      /unrecognised permission seed statement/,
    ],
    [
      "a parenthesised table name",
      "INSERT INTO (built_in_role_permissions)(role_name,permission) VALUES ('child','node:deploy');",
      /unrecognised permission seed statement/,
    ],
    [
      "an AS alias",
      "INSERT INTO built_in_role_permissions AS g(role_name,permission) VALUES ('child','node:deploy');",
      /unrecognised permission seed statement/,
    ],
    [
      "a bare alias",
      "INSERT INTO permissions p(id) VALUES ('server:delete');",
      /unrecognised permission seed statement/,
    ],
    [
      "a block comment between keywords",
      "INSERT /* seed */ INTO built_in_role_permissions(role_name,permission) VALUES ('child','node:deploy');",
      /unrecognised permission seed statement/,
    ],
    [
      "a line comment between keywords",
      "INSERT -- seed\nINTO\n-- grants\nbuilt_in_role_permissions(role_name,permission) VALUES ('child','node:deploy');",
      /unrecognised permission seed statement/,
    ],
    [
      "a comment between the schema and the table",
      "INSERT INTO public/**/./**/permissions(id) VALUES ('server:delete');",
      /unrecognised permission seed statement/,
    ],
    [
      "a comment inside a seed's VALUES list",
      "INSERT INTO built_in_role_permissions(role_name,permission) VALUES ('viewer','backup:read') /* x */ ,('child','node:deploy');",
      /unrecognised built-in role seed/,
    ],
    [
      "a comment-separated DELETE",
      "DELETE/**/FROM ONLY built_in_role_permissions WHERE role_name='viewer';",
      /removes or rewrites permission seeds/,
    ],
    [
      "a unicode-escaped table name",
      "INSERT INTO U&\"built\\005Fin\\005Frole\\005Fpermissions\"(role_name,permission) VALUES ('child','node:deploy');",
      /uses U& unicode escapes/,
    ],
  ])("refuses %s instead of ignoring it", (_case, sql, error) => {
    expect(() => parsePermissionSeeds(add("9999_extra.sql", sql))).toThrow(
      error,
    );
  });
});
