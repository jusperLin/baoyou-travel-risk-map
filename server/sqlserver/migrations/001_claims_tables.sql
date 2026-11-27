IF DB_NAME() NOT IN (N'TRM_Claims_Test', N'TRM_Claims_Production')
  THROW 51000, '理赔迁移必须运行在指定的项目数据库中。', 1;
GO
IF OBJECT_ID(N'dbo.claim_import_batch', N'U') IS NULL
CREATE TABLE dbo.claim_import_batch (
  id char(64) NOT NULL CONSTRAINT PK_claim_import_batch PRIMARY KEY,
  file_sha256 char(64) NOT NULL, source_name nvarchar(512) NOT NULL,
  imported_at datetime2(3) NOT NULL,
  audit_json nvarchar(max) NOT NULL CONSTRAINT CK_claim_import_batch_audit CHECK(ISJSON(audit_json)=1)
);
GO
IF OBJECT_ID(N'dbo.claim_identity', N'U') IS NULL
CREATE TABLE dbo.claim_identity (
  source_system nvarchar(128) NOT NULL CONSTRAINT DF_claim_identity_system DEFAULT N'travel-claims',
  source_id nvarchar(256) NOT NULL, display_id nvarchar(64) NOT NULL CONSTRAINT UQ_claim_identity_display UNIQUE,
  CONSTRAINT PK_claim_identity PRIMARY KEY(source_system, source_id)
);
GO
IF OBJECT_ID(N'dbo.claim_source_record', N'U') IS NULL
CREATE TABLE dbo.claim_source_record (
  batch_id char(64) NOT NULL, source_row int NOT NULL, source_id nvarchar(256) NOT NULL,
  source_system nvarchar(128) NOT NULL CONSTRAINT DF_claim_source_system DEFAULT N'travel-claims',
  scope nvarchar(32) NOT NULL,
  source_data_json nvarchar(max) NOT NULL CONSTRAINT CK_claim_source_data CHECK(ISJSON(source_data_json)=1),
  issues_json nvarchar(max) NOT NULL CONSTRAINT CK_claim_source_issues CHECK(ISJSON(issues_json)=1),
  CONSTRAINT PK_claim_source_record PRIMARY KEY(batch_id, source_row),
  CONSTRAINT UQ_claim_source_record_source UNIQUE(batch_id, source_system, source_id),
  CONSTRAINT FK_claim_source_record_batch FOREIGN KEY(batch_id) REFERENCES dbo.claim_import_batch(id)
);
GO
IF OBJECT_ID(N'dbo.claim_case', N'U') IS NULL
CREATE TABLE dbo.claim_case (
  batch_id char(64) NOT NULL, display_id nvarchar(64) NOT NULL,
  reported_on date NULL, closed_on date NULL,
  province_code char(6) NULL, city_code char(6) NULL, district_code char(6) NULL,
  claim_type nvarchar(64) NOT NULL, amount_minor bigint NOT NULL,
  public_record_json nvarchar(max) NOT NULL CONSTRAINT CK_claim_case_public CHECK(ISJSON(public_record_json)=1),
  CONSTRAINT PK_claim_case PRIMARY KEY(batch_id, display_id),
  CONSTRAINT FK_claim_case_batch FOREIGN KEY(batch_id) REFERENCES dbo.claim_import_batch(id)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.claim_case') AND name=N'IX_claim_case_date_region')
  CREATE INDEX IX_claim_case_date_region ON dbo.claim_case(batch_id, reported_on, province_code, city_code, district_code);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.claim_case') AND name=N'IX_claim_case_closed_date_region')
  CREATE INDEX IX_claim_case_closed_date_region ON dbo.claim_case(batch_id, closed_on, province_code, city_code, district_code);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.claim_case') AND name=N'IX_claim_case_type')
  CREATE INDEX IX_claim_case_type ON dbo.claim_case(batch_id, claim_type);
GO
IF OBJECT_ID(N'dbo.claim_current_batch', N'U') IS NULL
CREATE TABLE dbo.claim_current_batch (
  singleton tinyint NOT NULL CONSTRAINT PK_claim_current_batch PRIMARY KEY CONSTRAINT CK_claim_current_batch_singleton CHECK(singleton=1),
  batch_id char(64) NOT NULL CONSTRAINT FK_claim_current_batch_batch REFERENCES dbo.claim_import_batch(id)
);
GO
IF OBJECT_ID(N'dbo.claim_operation_lock', N'U') IS NULL
CREATE TABLE dbo.claim_operation_lock(singleton tinyint NOT NULL CONSTRAINT PK_claim_operation_lock PRIMARY KEY CONSTRAINT CK_claim_operation_lock_singleton CHECK(singleton=1));
IF NOT EXISTS (SELECT 1 FROM dbo.claim_operation_lock WHERE singleton=1) INSERT dbo.claim_operation_lock(singleton) VALUES(1);
GO
IF OBJECT_ID(N'dbo.claim_batch_release', N'U') IS NULL
CREATE TABLE dbo.claim_batch_release (
  batch_id char(64) NOT NULL CONSTRAINT PK_claim_batch_release PRIMARY KEY CONSTRAINT FK_claim_batch_release_batch REFERENCES dbo.claim_import_batch(id),
  reviewed_by nvarchar(128) NOT NULL, change_reference nvarchar(128) NOT NULL, reviewed_at datetime2(3) NOT NULL,
  amount_metric_approved bit NOT NULL CONSTRAINT DF_claim_release_approved DEFAULT 0,
  amount_metric_approval_reference nvarchar(128) NULL, amount_metric_currency char(3) NULL,
  amount_metric_unit nvarchar(32) NULL, amount_metric_definition nvarchar(512) NULL,
  unresolved_count int NOT NULL CONSTRAINT DF_claim_release_unresolved DEFAULT 0,
  unresolved_acknowledged bit NOT NULL CONSTRAINT DF_claim_release_ack DEFAULT 0, batch_checksum char(64) NULL
);
GO
IF OBJECT_ID(N'dbo.claim_review_decision', N'U') IS NULL
CREATE TABLE dbo.claim_review_decision (
  id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_claim_review_decision PRIMARY KEY,
  batch_id char(64) NOT NULL CONSTRAINT FK_claim_review_decision_batch REFERENCES dbo.claim_import_batch(id),
  source_row int NOT NULL, issue_index int NOT NULL, issue_key char(64) NULL, issue_text nvarchar(1000) NOT NULL,
  resolution nvarchar(16) NOT NULL CONSTRAINT CK_claim_review_resolution CHECK(resolution IN (N'location',N'type',N'unresolved')),
  target_value nvarchar(128) NULL, reviewer nvarchar(128) NOT NULL, change_reference nvarchar(128) NOT NULL,
  rationale nvarchar(1000) NOT NULL, created_at datetime2(3) NOT NULL CONSTRAINT DF_claim_review_created DEFAULT SYSUTCDATETIME()
);
GO
IF OBJECT_ID(N'dbo.claim_batch_activation', N'U') IS NULL
CREATE TABLE dbo.claim_batch_activation (
  id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_claim_batch_activation PRIMARY KEY,
  previous_batch_id char(64) NULL CONSTRAINT FK_claim_activation_previous REFERENCES dbo.claim_import_batch(id),
  batch_id char(64) NOT NULL CONSTRAINT FK_claim_activation_batch REFERENCES dbo.claim_import_batch(id),
  action nvarchar(16) NOT NULL CONSTRAINT CK_claim_activation_action CHECK(action IN (N'activate',N'rollback')),
  actor nvarchar(128) NOT NULL, change_reference nvarchar(128) NOT NULL,
  created_at datetime2(3) NOT NULL CONSTRAINT DF_claim_activation_created DEFAULT SYSUTCDATETIME(),
  unresolved_count int NOT NULL CONSTRAINT DF_claim_activation_unresolved DEFAULT 0,
  unresolved_acknowledged bit NOT NULL CONSTRAINT DF_claim_activation_ack DEFAULT 0
);
GO
