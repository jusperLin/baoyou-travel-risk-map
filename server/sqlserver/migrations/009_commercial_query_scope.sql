IF DB_NAME() NOT IN (N'TRM_Claims_Test', N'TRM_Claims_Production')
  THROW 51000, '理赔迁移必须运行在指定的项目数据库中。', 1;
GO
CREATE OR ALTER PROCEDURE dbo.claim_public_summary
  @start date,@end date,@type nvarchar(64),@province nvarchar(6)=NULL,@city nvarchar(6)=NULL,
  @direct_province bit=0,@include_amount bit=0,@version char(64),@district nvarchar(6)=NULL,@unallocated bit=0
AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @batch char(64),@approved bit,@basis nvarchar(16),@first date,@last date;
  SELECT @batch=version,@approved=amount_metric_approved,@basis=date_basis,@first=earliest_date,@last=latest_date FROM dbo.claim_active_dataset;
  IF @batch IS NULL THROW 51001,'No released claims dataset',1;
  IF @batch<>@version THROW 51002,'Requested dataset version is not active',1;
  IF @start>@end THROW 51003,'Invalid reporting date range',1;
  WITH grouped AS (
    SELECT CASE
        WHEN @city IS NOT NULL OR @district IS NOT NULL THEN district_code
        WHEN @province IS NOT NULL AND @direct_province=0 THEN city_code
        ELSE province_code END AS code,
      COUNT_BIG(*) AS n,SUM(CONVERT(decimal(38,0),amount_minor)) AS amount
    FROM dbo.claim_case
    WHERE batch_id=@batch
      AND ((@basis=N'reported' AND reported_on BETWEEN @start AND @end)
        OR (@basis=N'closed' AND (closed_on BETWEEN @start AND @end
          OR (closed_on IS NULL AND closed_window_start>=@start AND closed_window_end_exclusive<=DATEADD(day,1,@end))
          OR (closed_on IS NULL AND closed_window_start IS NULL AND @start=@first AND @end=@last))))
      AND (@type=N'all' OR claim_type=@type)
      AND (@province IS NULL OR province_code=@province)
      AND (@city IS NULL OR city_code=@city)
      AND (@district IS NULL OR district_code=@district)
      AND (@unallocated=0 OR CASE
        WHEN @city IS NOT NULL OR @district IS NOT NULL THEN district_code
        WHEN @province IS NOT NULL AND @direct_province=0 THEN city_code
        ELSE province_code END IS NULL)
      AND (province_code IS NULL OR province_code IN
        ('110000','120000','130000','140000','150000','210000','220000','230000','310000','320000','330000','340000','350000','360000','370000','410000','420000','430000','440000','450000','460000','500000','510000','520000','530000','540000','610000','620000','630000','640000','650000'))
    GROUP BY CASE
        WHEN @city IS NOT NULL OR @district IS NOT NULL THEN district_code
        WHEN @province IS NOT NULL AND @direct_province=0 THEN city_code
        ELSE province_code END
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
CREATE OR ALTER PROCEDURE dbo.claim_public_cases
  @start date,@end date,@type nvarchar(64),@province nvarchar(6)=NULL,@city nvarchar(6)=NULL,@district nvarchar(6)=NULL,
  @direct_province bit=0,@unallocated bit=0,@page int=1,@page_size int=8,@include_amount bit=0,@version char(64)
AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @batch char(64),@approved bit,@basis nvarchar(16),@first date,@last date;
  SELECT @batch=version,@approved=amount_metric_approved,@basis=date_basis,@first=earliest_date,@last=latest_date FROM dbo.claim_active_dataset;
  IF @batch IS NULL THROW 51001,'No released claims dataset',1;
  IF @batch<>@version THROW 51002,'Requested dataset version is not active',1;
  IF @start>@end THROW 51003,'Invalid reporting date range',1;
  IF @page<1 OR @page>100000 OR @page_size<1 OR @page_size>50 THROW 51005,'Invalid claims page',1;
  WITH filtered AS (
    SELECT c.display_id,c.province_code,c.city_code,c.district_code,c.claim_type,c.amount_minor,
      JSON_VALUE(c.public_record_json,'$.activityType') AS activity_type,
      COALESCE(TRY_CONVERT(date,JSON_VALUE(c.public_record_json,'$.occurredOn')),CONVERT(date,c.occurred_at)) AS occurred_on,
      COALESCE(TRY_CONVERT(date,JSON_VALUE(c.public_record_json,'$.reportedOn')),c.reported_on) AS reported_on,
      COALESCE(TRY_CONVERT(date,JSON_VALUE(c.public_record_json,'$.closedOn')),c.closed_on) AS closed_on
    FROM dbo.claim_case c
    WHERE c.batch_id=@batch
      AND ((@basis=N'reported' AND c.reported_on BETWEEN @start AND @end)
        OR (@basis=N'closed' AND (c.closed_on BETWEEN @start AND @end
          OR (c.closed_on IS NULL AND c.closed_window_start>=@start AND c.closed_window_end_exclusive<=DATEADD(day,1,@end))
          OR (c.closed_on IS NULL AND c.closed_window_start IS NULL AND @start=@first AND @end=@last))))
      AND (@type=N'all' OR c.claim_type=@type)
      AND (@province IS NULL OR c.province_code=@province)
      AND (@city IS NULL OR c.city_code=@city)
      AND (@district IS NULL OR c.district_code=@district)
      AND (@unallocated=0 OR CASE
        WHEN @city IS NOT NULL OR @district IS NOT NULL THEN c.district_code
        WHEN @province IS NOT NULL AND @direct_province=0 THEN c.city_code
        ELSE c.province_code END IS NULL)
      AND (c.province_code IS NULL OR c.province_code IN
        ('110000','120000','130000','140000','150000','210000','220000','230000','310000','320000','330000','340000','350000','360000','370000','410000','420000','430000','440000','450000','460000','500000','510000','520000','530000','540000','610000','620000','630000','640000','650000'))
  )
  SELECT COUNT_BIG(*) AS total_count,
    CASE WHEN @include_amount=1 AND @approved=1 THEN SUM(CONVERT(decimal(38,0),amount_minor)) END AS total_paid_fen,
    COALESCE((SELECT display_id AS id,claim_type AS type,activity_type AS activityType,
        CONVERT(varchar(10),occurred_on,23) AS occurredOn,CONVERT(varchar(10),reported_on,23) AS reportedOn,
        CONVERT(varchar(10),closed_on,23) AS closedOn,province_code AS provinceCode,city_code AS cityCode,
        district_code AS districtCode,
        CASE WHEN @include_amount=1 AND @approved=1 THEN amount_minor END AS paidFen,
        CASE WHEN district_code IS NOT NULL THEN district_code WHEN city_code IS NOT NULL THEN city_code ELSE province_code END AS regionCode
      FROM filtered ORDER BY CASE WHEN @include_amount=1 AND @approved=1 THEN amount_minor END DESC,display_id
      OFFSET ((@page-1)*@page_size) ROWS FETCH NEXT @page_size ROWS ONLY FOR JSON PATH),'[]') AS items_json
  FROM filtered;
END;
GO
GRANT EXECUTE ON dbo.claim_public_summary TO claims_api;
GRANT EXECUTE ON dbo.claim_public_cases TO claims_api;
