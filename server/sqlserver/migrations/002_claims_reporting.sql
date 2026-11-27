CREATE OR ALTER VIEW dbo.claim_active_dataset AS
WITH active AS (
  SELECT b.id, b.imported_at, r.reviewed_at,
    TRY_CONVERT(date,JSON_VALUE(b.audit_json,'$.earliestDate')) AS earliest_date,
    TRY_CONVERT(date,JSON_VALUE(b.audit_json,'$.latestDate')) AS latest_date,
    COALESCE(JSON_VALUE(b.audit_json,'$.dateBasis'),'reported') AS date_basis,
    r.amount_metric_approved,r.amount_metric_approval_reference,r.amount_metric_currency,r.amount_metric_unit,r.amount_metric_definition,
    r.unresolved_count,r.unresolved_acknowledged,
    (SELECT COUNT_BIG(*) FROM dbo.claim_case c WHERE c.batch_id=b.id AND (c.province_code IS NULL OR c.province_code IN
      ('110000','120000','130000','140000','150000','210000','220000','230000','310000','320000','330000','340000','350000','360000','370000','410000','420000','430000','440000','450000','460000','500000','510000','520000','530000','540000','610000','620000','630000','640000','650000'))) AS included_count,
    (SELECT COUNT_BIG(*) FROM dbo.claim_case c WHERE c.batch_id=b.id AND c.province_code IS NULL) AS unknown_location_count,
    (SELECT COUNT_BIG(*) FROM dbo.claim_case c WHERE c.batch_id=b.id AND c.claim_type=N'类型未明确' AND (c.province_code IS NULL OR c.province_code IN
      ('110000','120000','130000','140000','150000','210000','220000','230000','310000','320000','330000','340000','350000','360000','370000','410000','420000','430000','440000','450000','460000','500000','510000','520000','530000','540000','610000','620000','630000','640000','650000'))) AS unknown_type_count,
    (SELECT COUNT_BIG(*) FROM dbo.claim_source_record s WHERE s.batch_id=b.id AND s.scope<>N'excluded' AND EXISTS (
      SELECT 1 FROM OPENJSON(s.issues_json) j WHERE COALESCE((SELECT TOP(1) d.resolution FROM dbo.claim_review_decision d
        WHERE d.batch_id=s.batch_id AND d.source_row=s.source_row AND d.issue_index=TRY_CONVERT(int,j.[key]) ORDER BY d.id DESC),N'unresolved') NOT IN (N'location',N'type'))) AS issue_record_count
  FROM dbo.claim_import_batch b
  JOIN dbo.claim_current_batch c ON c.batch_id=b.id
  JOIN dbo.claim_batch_release r ON r.batch_id=b.id
  WHERE c.singleton=1
), protected AS (
  SELECT *,
    CASE WHEN unresolved_count=0 THEN CONVERT(bit,0) WHEN unresolved_count>=10 THEN unresolved_acknowledged ELSE NULL END AS unresolved_ack_safe,
    CASE WHEN included_count>=10 AND (unknown_location_count=0 OR unknown_location_count>=10) AND included_count-unknown_location_count>=10
      AND (unknown_type_count=0 OR unknown_type_count>=10) AND included_count-unknown_type_count>=10
      AND (issue_record_count=0 OR issue_record_count>=10) AND included_count-issue_record_count>=10 THEN 1 ELSE 0 END AS coverage_safe
  FROM active
)
SELECT id AS version,imported_at,reviewed_at,unresolved_ack_safe AS unresolved_acknowledged,
  earliest_date,latest_date,date_basis,
  CASE WHEN amount_metric_approved=1 AND amount_metric_approval_reference IS NOT NULL AND amount_metric_currency IS NOT NULL
    AND amount_metric_unit IS NOT NULL AND amount_metric_definition IS NOT NULL THEN 1 ELSE 0 END AS amount_metric_approved,
  amount_metric_currency,amount_metric_unit,amount_metric_definition,
  CASE WHEN coverage_safe=1 THEN included_count END AS included_count,
  CASE WHEN coverage_safe=1 THEN included_count-unknown_location_count END AS located_count,
  CASE WHEN coverage_safe=1 THEN unknown_location_count END AS unknown_location_count,
  CASE WHEN coverage_safe=1 THEN unknown_type_count END AS unknown_type_count,
  CASE WHEN coverage_safe=1 THEN issue_record_count END AS issue_record_count,
  CASE WHEN coverage_safe=1 THEN CAST(100.0*(included_count-unknown_location_count)/NULLIF(included_count,0) AS decimal(6,2)) END AS location_coverage_rate
FROM protected;
GO
CREATE OR ALTER PROCEDURE dbo.claim_public_summary
  @start date,@end date,@type nvarchar(64),@province nvarchar(6)=NULL,@city nvarchar(6)=NULL,
  @direct_province bit=0,@include_amount bit=0,@version char(64)
AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @batch char(64),@approved bit,@basis nvarchar(16),@first date,@last date;
  SELECT @batch=version,@approved=amount_metric_approved,@basis=date_basis,@first=earliest_date,@last=latest_date FROM dbo.claim_active_dataset;
  IF @batch IS NULL THROW 51001,'No released claims dataset',1;
  IF @batch<>@version THROW 51002,'Requested dataset version is not active',1;
  IF @start<>@first OR @end<>@last OR @type<>N'all' THROW 51003,'Commercial reporting requires the released full date range and all claim types',1;
  IF @province IS NOT NULL OR @city IS NOT NULL OR @direct_province=1 THROW 51004,'Commercial reporting is limited to nationwide province summaries',1;
  WITH grouped AS (
    SELECT province_code AS code,COUNT_BIG(*) AS n,SUM(CONVERT(decimal(38,0),amount_minor)) AS amount
    FROM dbo.claim_case WHERE batch_id=@batch
      AND ((@basis=N'reported' AND reported_on BETWEEN @start AND @end)
        OR (@basis=N'closed' AND (closed_on IS NULL OR closed_on BETWEEN @start AND @end)))
      AND (province_code IS NULL OR province_code IN
        ('110000','120000','130000','140000','150000','210000','220000','230000','310000','320000','330000','340000','350000','360000','370000','410000','420000','430000','440000','450000','460000','500000','510000','520000','530000','540000','610000','620000','630000','640000','650000'))
    GROUP BY province_code
  ), classified AS (
    SELECT *,SUM(CASE WHEN n BETWEEN 1 AND 9 THEN 1 ELSE 0 END) OVER() AS small_cells,
      MIN(CASE WHEN n>=10 THEN n END) OVER() AS complementary_count FROM grouped
  ), masks AS (
    SELECT *,CONVERT(bit,CASE WHEN n BETWEEN 1 AND 9 OR (small_cells=1 AND n=complementary_count) THEN 1 ELSE 0 END) AS suppressed,
      CONVERT(bit,CASE WHEN small_cells=1 AND complementary_count IS NULL THEN 1 ELSE 0 END) AS scope_suppressed FROM classified
  ), protection AS (
    SELECT MAX(CONVERT(int,CASE WHEN suppressed=1 OR scope_suppressed=1 THEN 1 ELSE 0 END)) AS any_hidden FROM masks
  )
  SELECT code AS child_code,
    CASE WHEN suppressed=1 OR scope_suppressed=1 THEN NULL ELSE n END AS claim_count,
    CASE WHEN @include_amount=1 AND @approved=1 AND protection.any_hidden=0 THEN amount END AS amount_minor,
    CONVERT(bit,CASE WHEN suppressed=1 OR scope_suppressed=1 THEN 1 ELSE 0 END) AS suppressed,scope_suppressed
  FROM masks CROSS JOIN protection;
END;
GO
