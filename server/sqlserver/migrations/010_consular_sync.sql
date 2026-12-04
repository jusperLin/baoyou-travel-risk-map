IF DB_NAME() NOT IN (N'TRM_Claims_Test', N'TRM_Claims_Production')
  THROW 51000, '资讯同步迁移必须运行在指定的项目数据库中。', 1;
GO
IF OBJECT_ID(N'dbo.consular_sync_state', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.consular_sync_state (
    id tinyint NOT NULL CONSTRAINT PK_consular_sync_state PRIMARY KEY,
    payload_json nvarchar(max) NOT NULL,
    content_hash char(64) NOT NULL,
    updated_at datetime2(3) NOT NULL CONSTRAINT DF_consular_sync_state_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_consular_sync_state_singleton CHECK (id = 1),
    CONSTRAINT CK_consular_sync_state_json CHECK (ISJSON(payload_json) = 1)
  );
END;
GO
IF OBJECT_ID(N'dbo.consular_sync_lease', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.consular_sync_lease (
    id tinyint NOT NULL CONSTRAINT PK_consular_sync_lease PRIMARY KEY,
    owner uniqueidentifier NULL,
    expires_at datetime2(3) NULL,
    CONSTRAINT CK_consular_sync_lease_singleton CHECK (id = 1)
  );
  INSERT dbo.consular_sync_lease(id, owner, expires_at) VALUES (1, NULL, NULL);
END;
GO
IF OBJECT_ID(N'dbo.consular_sync_run', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.consular_sync_run (
    run_id uniqueidentifier NOT NULL CONSTRAINT PK_consular_sync_run PRIMARY KEY,
    started_at datetime2(3) NOT NULL,
    completed_at datetime2(3) NULL,
    status varchar(32) NOT NULL,
    source_count int NOT NULL,
    published_count int NULL,
    error_summary nvarchar(2000) NULL
  );
END;
GO
IF DATABASE_PRINCIPAL_ID(N'claims_consular_sync') IS NULL CREATE ROLE claims_consular_sync;
GRANT SELECT, INSERT, UPDATE ON dbo.consular_sync_state TO claims_consular_sync;
GRANT SELECT, UPDATE ON dbo.consular_sync_lease TO claims_consular_sync;
GRANT SELECT, INSERT, UPDATE ON dbo.consular_sync_run TO claims_consular_sync;
