GRANT USAGE ON SCHEMA public TO claims_api, claims_importer, claims_releaser, claims_reviewer;

-- RLS is defense in depth for Supabase's exposed public schema. The API reaches
-- protected rows only through the owner-checked SECURITY DEFINER summary function.
ALTER TABLE claim_import_batch ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_identity ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_source_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_case ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_current_batch ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_operation_lock ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_batch_release ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_review_decision ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_batch_activation ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS claim_import_batch_importer_select ON claim_import_batch;
CREATE POLICY claim_import_batch_importer_select ON claim_import_batch FOR SELECT TO claims_importer USING (audit->>'importedBy' = session_user);
DROP POLICY IF EXISTS claim_import_batch_importer_insert ON claim_import_batch;
CREATE POLICY claim_import_batch_importer_insert ON claim_import_batch FOR INSERT TO claims_importer WITH CHECK (audit->>'importedBy' = session_user);
DROP POLICY IF EXISTS claim_import_batch_reviewer_select ON claim_import_batch;
CREATE POLICY claim_import_batch_reviewer_select ON claim_import_batch FOR SELECT TO claims_reviewer USING (true);
DROP POLICY IF EXISTS claim_import_batch_releaser_select ON claim_import_batch;
CREATE POLICY claim_import_batch_releaser_select ON claim_import_batch FOR SELECT TO claims_releaser USING (true);

DROP POLICY IF EXISTS claim_identity_importer_select ON claim_identity;
CREATE POLICY claim_identity_importer_select ON claim_identity FOR SELECT TO claims_importer USING (true);
DROP POLICY IF EXISTS claim_identity_importer_insert ON claim_identity;
CREATE POLICY claim_identity_importer_insert ON claim_identity FOR INSERT TO claims_importer WITH CHECK (true);
DROP POLICY IF EXISTS claim_identity_reviewer_select ON claim_identity;
CREATE POLICY claim_identity_reviewer_select ON claim_identity FOR SELECT TO claims_reviewer USING (true);
DROP POLICY IF EXISTS claim_identity_releaser_select ON claim_identity;
CREATE POLICY claim_identity_releaser_select ON claim_identity FOR SELECT TO claims_releaser USING (true);

DROP POLICY IF EXISTS claim_source_record_importer_select ON claim_source_record;
CREATE POLICY claim_source_record_importer_select ON claim_source_record FOR SELECT TO claims_importer USING (
  EXISTS (SELECT 1 FROM claim_import_batch b WHERE b.id = claim_source_record.batch_id AND b.audit->>'importedBy' = session_user)
);
DROP POLICY IF EXISTS claim_source_record_importer_insert ON claim_source_record;
CREATE POLICY claim_source_record_importer_insert ON claim_source_record FOR INSERT TO claims_importer WITH CHECK (
  EXISTS (SELECT 1 FROM claim_import_batch b WHERE b.id = claim_source_record.batch_id AND b.audit->>'importedBy' = session_user)
);
DROP POLICY IF EXISTS claim_source_record_reviewer_select ON claim_source_record;
CREATE POLICY claim_source_record_reviewer_select ON claim_source_record FOR SELECT TO claims_reviewer USING (true);
DROP POLICY IF EXISTS claim_source_record_releaser_select ON claim_source_record;
CREATE POLICY claim_source_record_releaser_select ON claim_source_record FOR SELECT TO claims_releaser USING (true);

DROP POLICY IF EXISTS claim_case_importer_select ON claim_case;
CREATE POLICY claim_case_importer_select ON claim_case FOR SELECT TO claims_importer USING (
  EXISTS (SELECT 1 FROM claim_import_batch b WHERE b.id = claim_case.batch_id AND b.audit->>'importedBy' = session_user)
);
DROP POLICY IF EXISTS claim_case_importer_insert ON claim_case;
CREATE POLICY claim_case_importer_insert ON claim_case FOR INSERT TO claims_importer WITH CHECK (
  EXISTS (SELECT 1 FROM claim_import_batch b WHERE b.id = claim_case.batch_id AND b.audit->>'importedBy' = session_user)
  AND NOT EXISTS (SELECT 1 FROM claim_batch_release r WHERE r.batch_id = claim_case.batch_id)
);
DROP POLICY IF EXISTS claim_case_reviewer_select ON claim_case;
CREATE POLICY claim_case_reviewer_select ON claim_case FOR SELECT TO claims_reviewer USING (true);
DROP POLICY IF EXISTS claim_case_reviewer_update ON claim_case;
CREATE POLICY claim_case_reviewer_update ON claim_case FOR UPDATE TO claims_reviewer
  USING (NOT EXISTS (SELECT 1 FROM claim_batch_release r WHERE r.batch_id = claim_case.batch_id))
  WITH CHECK (NOT EXISTS (SELECT 1 FROM claim_batch_release r WHERE r.batch_id = claim_case.batch_id));
DROP POLICY IF EXISTS claim_case_releaser_select ON claim_case;
CREATE POLICY claim_case_releaser_select ON claim_case FOR SELECT TO claims_releaser USING (true);

DROP POLICY IF EXISTS claim_current_batch_importer_select ON claim_current_batch;
CREATE POLICY claim_current_batch_importer_select ON claim_current_batch FOR SELECT TO claims_importer USING (true);
DROP POLICY IF EXISTS claim_current_batch_reviewer_select ON claim_current_batch;
CREATE POLICY claim_current_batch_reviewer_select ON claim_current_batch FOR SELECT TO claims_reviewer USING (true);
DROP POLICY IF EXISTS claim_current_batch_releaser_all ON claim_current_batch;
CREATE POLICY claim_current_batch_releaser_all ON claim_current_batch FOR ALL TO claims_releaser USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS claim_operation_lock_reviewer_all ON claim_operation_lock;
CREATE POLICY claim_operation_lock_reviewer_all ON claim_operation_lock FOR ALL TO claims_reviewer USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS claim_operation_lock_releaser_all ON claim_operation_lock;
CREATE POLICY claim_operation_lock_releaser_all ON claim_operation_lock FOR ALL TO claims_releaser USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS claim_batch_release_importer_select ON claim_batch_release;
CREATE POLICY claim_batch_release_importer_select ON claim_batch_release FOR SELECT TO claims_importer USING (
  EXISTS (SELECT 1 FROM claim_import_batch b WHERE b.id = claim_batch_release.batch_id AND b.audit->>'importedBy' = session_user)
);
DROP POLICY IF EXISTS claim_batch_release_reviewer_select ON claim_batch_release;
CREATE POLICY claim_batch_release_reviewer_select ON claim_batch_release FOR SELECT TO claims_reviewer USING (true);
DROP POLICY IF EXISTS claim_batch_release_releaser_all ON claim_batch_release;
CREATE POLICY claim_batch_release_releaser_all ON claim_batch_release FOR ALL TO claims_releaser USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS claim_review_decision_reviewer_all ON claim_review_decision;
CREATE POLICY claim_review_decision_reviewer_all ON claim_review_decision FOR ALL TO claims_reviewer USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS claim_review_decision_releaser_select ON claim_review_decision;
CREATE POLICY claim_review_decision_releaser_select ON claim_review_decision FOR SELECT TO claims_releaser USING (true);

DROP POLICY IF EXISTS claim_batch_activation_releaser_all ON claim_batch_activation;
CREATE POLICY claim_batch_activation_releaser_all ON claim_batch_activation FOR ALL TO claims_releaser USING (true) WITH CHECK (true);

-- The application uses a direct Postgres connection. Supabase Data API roles
-- must not be able to read case/source rows or execute the aggregate function.
DO $$
DECLARE exposed_roles TEXT;
BEGIN
  SELECT string_agg(quote_ident(rolname), ', ' ORDER BY rolname)
    INTO exposed_roles FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role');
  IF exposed_roles IS NOT NULL THEN
    EXECUTE format('REVOKE ALL ON claim_identity, claim_source_record, claim_case, claim_import_batch, claim_current_batch, claim_batch_release, claim_batch_activation, claim_review_decision, claim_operation_lock, claim_active_dataset FROM %s', exposed_roles);
    EXECUTE format('REVOKE ALL ON SEQUENCE claim_batch_activation_id_seq, claim_review_decision_id_seq FROM %s', exposed_roles);
    EXECUTE format('REVOKE ALL ON FUNCTION claim_public_summary(date, date, text, text, text, boolean, boolean, text, text, boolean) FROM %s', exposed_roles);
  END IF;
END $$;

GRANT SELECT ON claim_active_dataset TO claims_api;
GRANT EXECUTE ON FUNCTION claim_public_summary(date, date, text, text, text, boolean, boolean, text, text, boolean) TO claims_api;

GRANT SELECT, INSERT ON claim_import_batch, claim_identity, claim_source_record, claim_case TO claims_importer;
GRANT SELECT ON claim_current_batch, claim_batch_release TO claims_importer;

GRANT SELECT ON claim_import_batch, claim_identity, claim_current_batch, claim_batch_release, claim_source_record, claim_review_decision, claim_case TO claims_releaser;
GRANT SELECT, UPDATE ON claim_operation_lock TO claims_releaser, claims_reviewer;
GRANT INSERT ON claim_batch_release TO claims_releaser;
GRANT INSERT, UPDATE ON claim_current_batch TO claims_releaser;
GRANT INSERT ON claim_batch_activation TO claims_releaser;
GRANT USAGE, SELECT ON SEQUENCE claim_batch_activation_id_seq TO claims_releaser;

GRANT SELECT ON claim_import_batch, claim_identity, claim_current_batch, claim_batch_release, claim_source_record, claim_review_decision, claim_case TO claims_reviewer;
GRANT UPDATE (province_code, city_code, district_code, claim_type, public_record) ON claim_case TO claims_reviewer;
GRANT INSERT ON claim_review_decision TO claims_reviewer;
GRANT USAGE, SELECT ON SEQUENCE claim_review_decision_id_seq TO claims_reviewer;
