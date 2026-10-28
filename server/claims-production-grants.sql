GRANT USAGE ON SCHEMA public TO claims_api, claims_importer, claims_releaser, claims_reviewer;

GRANT SELECT ON claim_active_dataset TO claims_api;
GRANT EXECUTE ON FUNCTION claim_public_summary(date, date, text, text, text, boolean, boolean, text) TO claims_api;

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
