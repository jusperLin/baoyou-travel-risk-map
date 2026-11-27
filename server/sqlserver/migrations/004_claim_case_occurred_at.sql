IF COL_LENGTH(N'dbo.claim_case', N'occurred_at') IS NULL
  ALTER TABLE dbo.claim_case ADD occurred_at datetime2(0) NULL;
GO
UPDATE c
SET occurred_at = TRY_CONVERT(datetime2(0), LEFT(JSON_VALUE(c.public_record_json, '$.occurredOn'), 19), 126)
FROM dbo.claim_case c
WHERE c.occurred_at IS NULL AND JSON_VALUE(c.public_record_json, '$.occurredOn') IS NOT NULL;
GO
GRANT UPDATE(occurred_at) ON dbo.claim_case TO claims_reviewer;
GO
