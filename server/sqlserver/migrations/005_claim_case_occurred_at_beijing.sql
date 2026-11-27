IF EXISTS (
  SELECT 1 FROM sys.columns c
  JOIN sys.types t ON t.user_type_id=c.user_type_id
  WHERE c.object_id=OBJECT_ID(N'dbo.claim_case') AND c.name=N'occurred_at' AND t.name=N'datetimeoffset'
)
BEGIN
  UPDATE dbo.claim_case
  SET occurred_at=CONVERT(datetime2(0),SWITCHOFFSET(occurred_at,'+08:00'))
  WHERE occurred_at IS NOT NULL;
  ALTER TABLE dbo.claim_case ALTER COLUMN occurred_at datetime2(0) NULL;
END;
GO
