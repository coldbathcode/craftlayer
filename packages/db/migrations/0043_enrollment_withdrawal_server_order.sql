-- RV-06: a pending identity request can be withdrawn, and the server list is paged
-- in registration order instead of by random UUID.
-- Enrollment rows stay immutable and retained. A withdrawal is a separate
-- append-only record, at most one per request; it removes a pending name and
-- never verifies an identity or grants access. Each withdrawal is its own durable,
-- idempotent management operation (kind identity_withdraw) with audit and outbox.
ALTER TABLE management_operations DROP CONSTRAINT management_operations_kind_check;
ALTER TABLE management_operations ADD CONSTRAINT management_operations_kind_check CHECK(kind IN ('adopt','observe','unregister','identity_enroll','identity_withdraw','backup_policy','backup_request','server_action'));
CREATE TABLE minecraft_identity_enrollment_withdrawals(
 organization_id uuid NOT NULL,enrollment_id uuid NOT NULL,server_id uuid NOT NULL,operation_id uuid NOT NULL,
 withdrawn_by uuid NOT NULL,withdrawn_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,enrollment_id),UNIQUE(organization_id,operation_id),
 FOREIGN KEY(organization_id,enrollment_id) REFERENCES minecraft_identity_enrollments(organization_id,id),
 FOREIGN KEY(organization_id,server_id,operation_id) REFERENCES management_operations(organization_id,server_id,id),
 FOREIGN KEY(organization_id,withdrawn_by) REFERENCES memberships(organization_id,user_id)
);
CREATE TRIGGER minecraft_identity_enrollment_withdrawals_immutable BEFORE UPDATE OR DELETE ON minecraft_identity_enrollment_withdrawals FOR EACH ROW EXECUTE FUNCTION management_immutable();
ALTER TABLE minecraft_identity_enrollment_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE minecraft_identity_enrollment_withdrawals FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON minecraft_identity_enrollment_withdrawals USING(organization_id=(SELECT nullif(current_setting('app.organization_id',true),'')::uuid)) WITH CHECK(organization_id=(SELECT nullif(current_setting('app.organization_id',true),'')::uuid));
GRANT SELECT,INSERT ON minecraft_identity_enrollment_withdrawals TO craftlayer_runtime;
-- Stable server pages: seek on (created_at,id) within the environment.
CREATE INDEX minecraft_servers_registration_order ON minecraft_servers(organization_id,environment_id,created_at,id);
