IF DB_NAME() NOT IN (N'TRM_Claims_Test', N'TRM_Claims_Production')
  THROW 51000, '理赔迁移必须运行在指定的项目数据库中。', 1;
GO
GRANT SELECT (occurred_at) ON dbo.claim_case TO claims_pilot_api;
GO
