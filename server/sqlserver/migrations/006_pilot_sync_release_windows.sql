IF DB_NAME() NOT IN (N'TRM_Claims_Test', N'TRM_Claims_Production')
  THROW 51000, '理赔迁移必须运行在指定的项目数据库中。', 1;
GO
IF COL_LENGTH(N'dbo.claim_case', N'closed_window_start') IS NULL
  ALTER TABLE dbo.claim_case ADD closed_window_start date NULL;
IF COL_LENGTH(N'dbo.claim_case', N'closed_window_end_exclusive') IS NULL
  ALTER TABLE dbo.claim_case ADD closed_window_end_exclusive date NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name=N'CK_claim_case_closed_window')
  ALTER TABLE dbo.claim_case ADD CONSTRAINT CK_claim_case_closed_window CHECK (
    (closed_window_start IS NULL AND closed_window_end_exclusive IS NULL)
    OR (closed_window_start IS NOT NULL AND closed_window_end_exclusive IS NOT NULL AND closed_window_start < closed_window_end_exclusive)
  );
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.claim_case') AND name=N'IX_claim_case_closed_window_region')
  CREATE INDEX IX_claim_case_closed_window_region ON dbo.claim_case(batch_id, closed_window_start, closed_window_end_exclusive, province_code, city_code, district_code);
IF OBJECT_ID(N'dbo.claim_sync_state',N'U') IS NULL
CREATE TABLE dbo.claim_sync_state(
  singleton tinyint NOT NULL CONSTRAINT PK_claim_sync_state PRIMARY KEY CONSTRAINT CK_claim_sync_state_singleton CHECK(singleton=1),
  hold_code nvarchar(64) NULL, hold_batch_id char(64) NULL, hold_since datetime2(3) NULL,
  changed_at datetime2(3) NOT NULL CONSTRAINT DF_claim_sync_state_changed DEFAULT SYSUTCDATETIME(),
  changed_by nvarchar(128) NULL, change_reference nvarchar(128) NULL
);
IF NOT EXISTS(SELECT 1 FROM dbo.claim_sync_state WHERE singleton=1) INSERT dbo.claim_sync_state(singleton) VALUES(1);
GO
ALTER TABLE dbo.claim_batch_release ALTER COLUMN reviewed_by nvarchar(128) NULL;
IF COL_LENGTH(N'dbo.claim_batch_release', N'release_mode') IS NULL
  ALTER TABLE dbo.claim_batch_release ADD release_mode nvarchar(16) NOT NULL CONSTRAINT DF_claim_release_mode DEFAULT(N'manual');
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name=N'CK_claim_batch_release_mode')
  ALTER TABLE dbo.claim_batch_release ADD CONSTRAINT CK_claim_batch_release_mode CHECK (release_mode IN (N'manual',N'automatic'));
GO
IF DATABASE_PRINCIPAL_ID(N'claims_pilot_api') IS NULL CREATE ROLE claims_pilot_api;
GO
GRANT SELECT (batch_id) ON dbo.claim_current_batch TO claims_pilot_api;
GRANT SELECT (id,audit_json) ON dbo.claim_import_batch TO claims_pilot_api;
GRANT SELECT (batch_id) ON dbo.claim_batch_release TO claims_pilot_api;
GRANT SELECT (batch_id,display_id,public_record_json,closed_window_start,closed_window_end_exclusive) ON dbo.claim_case TO claims_pilot_api;
GRANT SELECT (batch_id) ON dbo.claim_current_batch TO claims_reviewer;
GRANT SELECT ON dbo.claim_sync_state TO claims_importer;
GRANT UPDATE(hold_code,hold_batch_id,hold_since,changed_at,changed_by,change_reference) ON dbo.claim_sync_state TO claims_importer;
GRANT SELECT,UPDATE ON dbo.claim_sync_state TO claims_releaser;
GO
