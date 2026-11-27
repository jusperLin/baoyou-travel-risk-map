IF DATABASE_PRINCIPAL_ID(N'claims_api') IS NULL CREATE ROLE claims_api;
IF DATABASE_PRINCIPAL_ID(N'claims_importer') IS NULL CREATE ROLE claims_importer;
IF DATABASE_PRINCIPAL_ID(N'claims_reviewer') IS NULL CREATE ROLE claims_reviewer;
IF DATABASE_PRINCIPAL_ID(N'claims_releaser') IS NULL CREATE ROLE claims_releaser;
GO
GRANT SELECT ON dbo.claim_active_dataset TO claims_api;
GRANT EXECUTE ON dbo.claim_public_summary TO claims_api;

GRANT SELECT,INSERT ON dbo.claim_import_batch TO claims_importer;
GRANT SELECT,INSERT ON dbo.claim_identity TO claims_importer;
GRANT SELECT,INSERT ON dbo.claim_source_record TO claims_importer;
GRANT SELECT,INSERT ON dbo.claim_case TO claims_importer;

GRANT SELECT ON dbo.claim_import_batch TO claims_reviewer;
GRANT SELECT ON dbo.claim_identity TO claims_reviewer;
GRANT SELECT ON dbo.claim_source_record TO claims_reviewer;
GRANT SELECT ON dbo.claim_case TO claims_reviewer;
GRANT SELECT ON dbo.claim_review_decision TO claims_reviewer;
GRANT SELECT ON dbo.claim_batch_release TO claims_reviewer;
GRANT UPDATE(province_code,city_code,district_code,claim_type,public_record_json) ON dbo.claim_case TO claims_reviewer;
GRANT INSERT ON dbo.claim_review_decision TO claims_reviewer;

GRANT SELECT ON dbo.claim_import_batch TO claims_releaser;
GRANT SELECT ON dbo.claim_identity TO claims_releaser;
GRANT SELECT ON dbo.claim_source_record TO claims_releaser;
GRANT SELECT ON dbo.claim_case TO claims_releaser;
GRANT SELECT ON dbo.claim_review_decision TO claims_releaser;
GRANT SELECT ON dbo.claim_batch_release TO claims_releaser;
GRANT SELECT ON dbo.claim_current_batch TO claims_releaser;
GRANT INSERT ON dbo.claim_batch_release TO claims_releaser;
GRANT INSERT ON dbo.claim_batch_activation TO claims_releaser;
GRANT INSERT ON dbo.claim_current_batch TO claims_releaser;
GRANT UPDATE ON dbo.claim_current_batch TO claims_releaser;
GRANT UPDATE ON dbo.claim_operation_lock TO claims_releaser;
GRANT SELECT,UPDATE ON dbo.claim_operation_lock TO claims_reviewer;
GO

CREATE OR ALTER TRIGGER dbo.claim_source_record_immutable ON dbo.claim_source_record AFTER UPDATE AS
BEGIN
  SET NOCOUNT ON;
  THROW 51010,'Imported claim source records are immutable; stage a new batch to correct source data',1;
END;
GO
CREATE OR ALTER TRIGGER dbo.claim_source_record_released_immutable ON dbo.claim_source_record AFTER INSERT,UPDATE,DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM (SELECT batch_id FROM inserted UNION SELECT batch_id FROM deleted) x
    JOIN dbo.claim_batch_release r ON r.batch_id=x.batch_id)
    THROW 51011,'Released claim batches are immutable; stage a new batch to make corrections',1;
END;
GO
CREATE OR ALTER TRIGGER dbo.claim_case_released_immutable ON dbo.claim_case AFTER INSERT,UPDATE,DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM (SELECT batch_id FROM inserted UNION SELECT batch_id FROM deleted) x
    JOIN dbo.claim_batch_release r ON r.batch_id=x.batch_id)
    THROW 51012,'Released claim batches are immutable; stage a new batch to make corrections',1;
END;
GO
