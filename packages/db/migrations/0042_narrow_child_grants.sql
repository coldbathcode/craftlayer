-- RV-05: child accounts were given mission:pause, mission:cancel and stop:request on
-- every assigned world, so a child could affect missions an adult started there.
-- A child's world grants are observation plus approved-preset launch only (core
-- childWorldPermissions); remove every other scoped grant an existing child holds.
-- The child role ceiling and adult grants are unchanged.
CREATE POLICY rv05_migration_discovery ON organizations FOR SELECT TO craftlayer_migrator USING(true);
DO $$ DECLARE org uuid; BEGIN
 FOR org IN SELECT id FROM organizations LOOP
  PERFORM set_config('app.organization_id',org::text,true);
  WITH removed AS (
   DELETE FROM resource_grants g USING memberships m JOIN users u ON u.id=m.user_id
    WHERE g.organization_id=org AND m.organization_id=org AND m.id=g.membership_id
    AND u.account_type='child'
    AND g.permission NOT IN ('project:read','environment:read','mission:read','agent:read','event:read','preset:launch')
    RETURNING g.membership_id
  )
  -- Bump the membership version as a live grant change does, so issued execution
  -- grants and cached authority for the child are re-checked.
  UPDATE memberships SET auth_version=auth_version+1
   WHERE organization_id=org AND id IN (SELECT membership_id FROM removed);
 END LOOP;
 PERFORM set_config('app.organization_id','',true);
END $$;
DROP POLICY rv05_migration_discovery ON organizations;
