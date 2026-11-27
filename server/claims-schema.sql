CREATE TABLE IF NOT EXISTS claim_import_batch (
  id TEXT PRIMARY KEY, file_sha256 TEXT NOT NULL, source_name TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL, audit JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS claim_identity (
  source_system TEXT NOT NULL DEFAULT 'travel-claims', source_id TEXT NOT NULL,
  display_id TEXT NOT NULL UNIQUE, PRIMARY KEY (source_system, source_id)
);
ALTER TABLE claim_identity ADD COLUMN IF NOT EXISTS source_system TEXT NOT NULL DEFAULT 'travel-claims';
ALTER TABLE claim_identity DROP CONSTRAINT IF EXISTS claim_identity_pkey;
ALTER TABLE claim_identity ADD CONSTRAINT claim_identity_pkey PRIMARY KEY (source_system, source_id);
-- This private staging table deliberately omits names, staff, channels and age.
CREATE TABLE IF NOT EXISTS claim_source_record (
  batch_id TEXT REFERENCES claim_import_batch(id), source_row INTEGER NOT NULL,
  source_id TEXT NOT NULL, source_system TEXT NOT NULL DEFAULT 'travel-claims',
  scope TEXT NOT NULL, source_data JSONB NOT NULL, issues JSONB NOT NULL,
  PRIMARY KEY (batch_id, source_row), UNIQUE (batch_id, source_system, source_id)
);
ALTER TABLE claim_source_record ADD COLUMN IF NOT EXISTS source_system TEXT NOT NULL DEFAULT 'travel-claims';
ALTER TABLE claim_source_record DROP CONSTRAINT IF EXISTS claim_source_record_batch_id_source_id_key;
ALTER TABLE claim_source_record DROP CONSTRAINT IF EXISTS claim_source_record_batch_id_source_system_source_id_key;
ALTER TABLE claim_source_record DROP CONSTRAINT IF EXISTS claim_source_record_batch_source_key;
ALTER TABLE claim_source_record ADD CONSTRAINT claim_source_record_batch_source_key UNIQUE (batch_id, source_system, source_id);
CREATE TABLE IF NOT EXISTS claim_case (
  batch_id TEXT REFERENCES claim_import_batch(id), display_id TEXT NOT NULL,
  occurred_at TIMESTAMPTZ, reported_on DATE, closed_on DATE, closed_window_start DATE, closed_window_end_exclusive DATE,
  province_code TEXT, city_code TEXT, district_code TEXT,
  claim_type TEXT NOT NULL, amount_minor BIGINT NOT NULL, public_record JSONB NOT NULL,
  PRIMARY KEY (batch_id, display_id)
);
ALTER TABLE claim_case ALTER COLUMN reported_on DROP NOT NULL;
ALTER TABLE claim_case ADD COLUMN IF NOT EXISTS closed_on DATE;
ALTER TABLE claim_case ADD COLUMN IF NOT EXISTS occurred_at TIMESTAMPTZ;
ALTER TABLE claim_case ADD COLUMN IF NOT EXISTS closed_window_start DATE;
ALTER TABLE claim_case ADD COLUMN IF NOT EXISTS closed_window_end_exclusive DATE;
CREATE INDEX IF NOT EXISTS claim_case_date_region ON claim_case(batch_id, reported_on, province_code, city_code, district_code);
CREATE INDEX IF NOT EXISTS claim_case_closed_date_region ON claim_case(batch_id, closed_on, province_code, city_code, district_code);
CREATE INDEX IF NOT EXISTS claim_case_closed_window_region ON claim_case(batch_id, closed_window_start, closed_window_end_exclusive, province_code, city_code, district_code);
CREATE INDEX IF NOT EXISTS claim_case_type ON claim_case(batch_id, claim_type);
CREATE INDEX IF NOT EXISTS claim_case_batch_date_type ON claim_case(batch_id, reported_on, claim_type);
CREATE TABLE IF NOT EXISTS claim_current_batch (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1), batch_id TEXT REFERENCES claim_import_batch(id)
);
CREATE TABLE IF NOT EXISTS claim_operation_lock (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1)
);
INSERT INTO claim_operation_lock(singleton) VALUES (1) ON CONFLICT (singleton) DO NOTHING;
CREATE TABLE IF NOT EXISTS claim_batch_release (
  batch_id TEXT PRIMARY KEY REFERENCES claim_import_batch(id),
  reviewed_by TEXT, release_mode TEXT NOT NULL DEFAULT 'manual' CHECK (release_mode IN ('manual','automatic')), change_reference TEXT NOT NULL,
  reviewed_at TIMESTAMPTZ NOT NULL, amount_metric_approved BOOLEAN NOT NULL DEFAULT FALSE,
  amount_metric_approval_reference TEXT, amount_metric_currency TEXT,
  amount_metric_unit TEXT, amount_metric_definition TEXT,
  unresolved_count INTEGER NOT NULL DEFAULT 0,
  unresolved_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  batch_checksum TEXT
);
ALTER TABLE claim_batch_release ALTER COLUMN reviewed_by DROP NOT NULL;
ALTER TABLE claim_batch_release ADD COLUMN IF NOT EXISTS release_mode TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE claim_batch_release ADD COLUMN IF NOT EXISTS amount_metric_approved BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE claim_batch_release ADD COLUMN IF NOT EXISTS amount_metric_approval_reference TEXT;
ALTER TABLE claim_batch_release ADD COLUMN IF NOT EXISTS amount_metric_currency TEXT;
ALTER TABLE claim_batch_release ADD COLUMN IF NOT EXISTS amount_metric_unit TEXT;
ALTER TABLE claim_batch_release ADD COLUMN IF NOT EXISTS amount_metric_definition TEXT;
ALTER TABLE claim_batch_release ADD COLUMN IF NOT EXISTS unresolved_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE claim_batch_release ADD COLUMN IF NOT EXISTS unresolved_acknowledged BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE claim_batch_release ADD COLUMN IF NOT EXISTS batch_checksum TEXT;
CREATE TABLE IF NOT EXISTS claim_review_decision (
  id BIGSERIAL PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES claim_import_batch(id), source_row INTEGER NOT NULL,
  issue_index INTEGER NOT NULL, issue_key TEXT, issue_text TEXT NOT NULL,
  resolution TEXT NOT NULL CHECK (resolution IN ('location', 'type', 'unresolved')),
  target_value TEXT, reviewer TEXT NOT NULL, change_reference TEXT NOT NULL,
  rationale TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE claim_review_decision ADD COLUMN IF NOT EXISTS id BIGSERIAL;
ALTER TABLE claim_review_decision DROP CONSTRAINT IF EXISTS claim_review_decision_pkey;
ALTER TABLE claim_review_decision ADD CONSTRAINT claim_review_decision_pkey PRIMARY KEY (id);
ALTER TABLE claim_review_decision ADD COLUMN IF NOT EXISTS issue_key TEXT;
CREATE TABLE IF NOT EXISTS claim_batch_activation (
  id BIGSERIAL PRIMARY KEY, previous_batch_id TEXT REFERENCES claim_import_batch(id),
  batch_id TEXT NOT NULL REFERENCES claim_import_batch(id), action TEXT NOT NULL CHECK (action IN ('activate','rollback')),
  actor TEXT NOT NULL, change_reference TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  unresolved_count INTEGER NOT NULL DEFAULT 0, unresolved_acknowledged BOOLEAN NOT NULL DEFAULT FALSE
);
ALTER TABLE claim_batch_activation ADD COLUMN IF NOT EXISTS unresolved_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE claim_batch_activation ADD COLUMN IF NOT EXISTS unresolved_acknowledged BOOLEAN NOT NULL DEFAULT FALSE;

-- Production API can only read this restricted active-batch metadata view.
DROP VIEW IF EXISTS claim_active_dataset;
CREATE VIEW claim_active_dataset AS
  WITH active AS (
    SELECT b.id, b.imported_at, r.reviewed_at, r.unresolved_count, r.unresolved_acknowledged,
           COALESCE(b.audit->>'dateBasis', 'reported') AS date_basis,
           b.audit->>'earliestDate' AS earliest_date, b.audit->>'latestDate' AS latest_date,
           r.amount_metric_approved AND r.amount_metric_approval_reference IS NOT NULL
             AND r.amount_metric_currency IS NOT NULL AND r.amount_metric_unit IS NOT NULL
             AND r.amount_metric_definition IS NOT NULL AS amount_metric_approved,
           r.amount_metric_currency, r.amount_metric_unit, r.amount_metric_definition,
           (SELECT COUNT(*) FROM public.claim_case x WHERE x.batch_id = b.id AND (x.province_code IS NULL OR x.province_code IN (
             '110000', '120000', '130000', '140000', '150000', '210000', '220000', '230000',
             '310000', '320000', '330000', '340000', '350000', '360000', '370000', '410000',
             '420000', '430000', '440000', '450000', '460000', '500000', '510000', '520000',
             '530000', '540000', '610000', '620000', '630000', '640000', '650000'
           ))) AS included_count,
           (SELECT COUNT(*) FROM public.claim_case x WHERE x.batch_id = b.id AND x.province_code IS NULL) AS unknown_location_count,
           (SELECT COUNT(*) FROM public.claim_case x WHERE x.batch_id = b.id AND x.claim_type = '类型未明确' AND (x.province_code IS NULL OR x.province_code IN (
             '110000', '120000', '130000', '140000', '150000', '210000', '220000', '230000',
             '310000', '320000', '330000', '340000', '350000', '360000', '370000', '410000',
             '420000', '430000', '440000', '450000', '460000', '500000', '510000', '520000',
             '530000', '540000', '610000', '620000', '630000', '640000', '650000'
           ))) AS unknown_type_count,
         (SELECT COUNT(*) FROM public.claim_source_record x
           WHERE x.batch_id = b.id AND x.scope <> 'excluded' AND EXISTS (
             SELECT 1 FROM jsonb_array_elements_text(x.issues) WITH ORDINALITY issue(issue_text, issue_index)
              WHERE COALESCE((SELECT d.resolution FROM public.claim_review_decision d
                               WHERE d.batch_id = x.batch_id AND d.source_row = x.source_row AND d.issue_index = issue.issue_index - 1
                               ORDER BY d.id DESC LIMIT 1), 'unresolved') NOT IN ('location', 'type'))) AS issue_record_count
      FROM claim_import_batch b
      JOIN claim_current_batch c ON c.batch_id = b.id
      JOIN claim_batch_release r ON r.batch_id = b.id
     WHERE c.singleton = 1
  ), protected AS (
    SELECT active.*,
           included_count >= 10
             AND (unknown_location_count = 0 OR unknown_location_count >= 10) AND included_count - unknown_location_count >= 10
             AND (unknown_type_count = 0 OR unknown_type_count >= 10) AND included_count - unknown_type_count >= 10
             AND (issue_record_count = 0 OR issue_record_count >= 10) AND included_count - issue_record_count >= 10 AS coverage_safe
      FROM active
  )
  SELECT id AS version, imported_at, reviewed_at,
         CASE WHEN unresolved_count = 0 THEN FALSE WHEN unresolved_count >= 10 THEN unresolved_acknowledged ELSE NULL END AS unresolved_acknowledged,
         earliest_date, latest_date, date_basis,
         amount_metric_approved, amount_metric_currency, amount_metric_unit, amount_metric_definition,
         CASE WHEN coverage_safe THEN included_count ELSE NULL END AS included_count,
         CASE WHEN coverage_safe THEN included_count - unknown_location_count ELSE NULL END AS located_count,
         CASE WHEN coverage_safe THEN unknown_location_count ELSE NULL END AS unknown_location_count,
         CASE WHEN coverage_safe THEN unknown_type_count ELSE NULL END AS unknown_type_count,
         CASE WHEN coverage_safe THEN issue_record_count ELSE NULL END AS issue_record_count,
         CASE WHEN coverage_safe THEN (included_count - unknown_location_count)::numeric / NULLIF(included_count, 0) ELSE NULL END AS location_coverage_rate
    FROM protected;

-- The API role receives aggregated results only; it cannot SELECT individual claim rows.
DROP FUNCTION IF EXISTS claim_public_summary(date, date, text, text, text, boolean, boolean);
DROP FUNCTION IF EXISTS claim_public_summary(date, date, text, text, text, boolean, boolean, text);
DROP FUNCTION IF EXISTS claim_public_summary(date, date, text, text, text, boolean, boolean, text, text, boolean);
CREATE FUNCTION claim_public_summary(
  p_start date, p_end date, p_type text, p_province text, p_city text,
  p_direct_province boolean, p_include_amount boolean, p_expected_batch text,p_district text,p_unallocated boolean
) RETURNS TABLE(child_code text, claim_count bigint, amount_minor numeric, suppressed boolean, scope_suppressed boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  active_batch TEXT;
  earliest DATE;
  latest DATE;
  active_date_basis TEXT;
  amount_approved BOOLEAN;
BEGIN
  SELECT c.batch_id, (b.audit->>'earliestDate')::date, (b.audit->>'latestDate')::date,
         COALESCE(b.audit->>'dateBasis', 'reported'),
         COALESCE(r.amount_metric_approved AND r.amount_metric_approval_reference IS NOT NULL
           AND r.amount_metric_currency IS NOT NULL AND r.amount_metric_unit IS NOT NULL
           AND r.amount_metric_definition IS NOT NULL, FALSE)
    INTO active_batch, earliest, latest, active_date_basis, amount_approved
    FROM public.claim_current_batch c
    JOIN public.claim_import_batch b ON b.id = c.batch_id
    JOIN public.claim_batch_release r ON r.batch_id = c.batch_id
   WHERE c.singleton = 1;
  IF active_batch IS NULL THEN RAISE EXCEPTION 'No active claims batch'; END IF;
  IF active_date_basis NOT IN ('reported', 'closed') THEN RAISE EXCEPTION 'Unsupported claims date basis'; END IF;
  IF active_batch IS DISTINCT FROM p_expected_batch THEN RAISE EXCEPTION 'Active claims batch changed during query; retry'; END IF;
  RETURN QUERY
  WITH grouped AS (
    SELECT CASE WHEN p_city IS NOT NULL OR p_district IS NOT NULL THEN c.district_code
                WHEN p_province IS NOT NULL AND NOT p_direct_province THEN c.city_code
                ELSE c.province_code END AS code,
           COUNT(*)::bigint AS n, SUM(c.amount_minor)::numeric AS amount
      FROM public.claim_case c
     WHERE c.batch_id = active_batch
       AND ((active_date_basis = 'reported' AND c.reported_on BETWEEN p_start AND p_end)
           OR (active_date_basis = 'closed' AND (c.closed_on BETWEEN p_start AND p_end
           OR (c.closed_on IS NULL AND c.closed_window_start >= p_start AND c.closed_window_end_exclusive <= p_end + 1)
           OR (c.closed_on IS NULL AND c.closed_window_start IS NULL AND p_start = earliest AND p_end = latest))))
       AND (p_type = 'all' OR c.claim_type = p_type)
       AND (p_province IS NULL OR c.province_code = p_province)
       AND (p_city IS NULL OR c.city_code = p_city)
       AND (p_district IS NULL OR c.district_code = p_district)
       AND (NOT p_unallocated OR CASE WHEN p_city IS NOT NULL OR p_district IS NOT NULL THEN c.district_code
                                      WHEN p_province IS NOT NULL AND NOT p_direct_province THEN c.city_code
                                      ELSE c.province_code END IS NULL)
       AND (c.province_code IS NULL OR c.province_code IN (
         '110000', '120000', '130000', '140000', '150000', '210000', '220000', '230000',
         '310000', '320000', '330000', '340000', '350000', '360000', '370000', '410000',
         '420000', '430000', '440000', '450000', '460000', '500000', '510000', '520000',
         '530000', '540000', '610000', '620000', '630000', '640000', '650000'
       ))
    GROUP BY 1
  ), classified AS (
    SELECT g.*,
           COUNT(*) FILTER (WHERE n > 0 AND n < 10) OVER () AS small_cells,
           MIN(n) FILTER (WHERE n >= 10) OVER () AS complementary_count
      FROM grouped g
  ), masks AS (
    SELECT c.*,
           (n > 0 AND n < 10) OR (small_cells = 1 AND n = complementary_count) AS hidden,
           (small_cells = 1 AND complementary_count IS NULL) AS hide_scope
      FROM classified c
  ), protection AS (
    SELECT BOOL_OR(hidden OR hide_scope) AS any_hidden
      FROM masks
  )
  SELECT masks.code,
         CASE WHEN masks.hidden OR masks.hide_scope THEN NULL ELSE masks.n END,
         CASE WHEN p_include_amount AND amount_approved AND NOT protection.any_hidden
              THEN masks.amount ELSE NULL END,
         masks.hidden OR masks.hide_scope,
         masks.hide_scope
    FROM masks CROSS JOIN protection;
END;
$function$;

CREATE OR REPLACE FUNCTION claim_public_cases(
  p_start date,p_end date,p_type text,p_province text,p_city text,p_district text,p_direct_province boolean,
  p_unallocated boolean,p_page integer,p_page_size integer,p_include_amount boolean,p_expected_batch text
) RETURNS TABLE(total_count bigint,total_paid_fen numeric,items_json jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  active_batch TEXT;
  earliest DATE;
  latest DATE;
  active_date_basis TEXT;
  amount_approved BOOLEAN;
BEGIN
  SELECT c.batch_id,(b.audit->>'earliestDate')::date,(b.audit->>'latestDate')::date,
         COALESCE(b.audit->>'dateBasis','reported'),
         COALESCE(r.amount_metric_approved AND r.amount_metric_approval_reference IS NOT NULL
           AND r.amount_metric_currency IS NOT NULL AND r.amount_metric_unit IS NOT NULL
           AND r.amount_metric_definition IS NOT NULL,FALSE)
    INTO active_batch,earliest,latest,active_date_basis,amount_approved
    FROM public.claim_current_batch c JOIN public.claim_import_batch b ON b.id=c.batch_id
    JOIN public.claim_batch_release r ON r.batch_id=c.batch_id WHERE c.singleton=1;
  IF active_batch IS NULL THEN RAISE EXCEPTION 'No released claims dataset'; END IF;
  IF active_batch IS DISTINCT FROM p_expected_batch THEN RAISE EXCEPTION 'Active claims batch changed during query; retry'; END IF;
  IF p_start > p_end OR p_page < 1 OR p_page > 100000 OR p_page_size < 1 OR p_page_size > 50 THEN RAISE EXCEPTION 'Invalid claims query'; END IF;
  RETURN QUERY
  WITH filtered AS (
    SELECT c.display_id,c.province_code,c.city_code,c.district_code,c.claim_type,c.amount_minor,
      c.public_record->>'activityType' AS activity_type,
      COALESCE((c.public_record->>'occurredOn')::date,(c.occurred_at AT TIME ZONE 'Asia/Shanghai')::date) AS occurred_on,
      COALESCE((c.public_record->>'reportedOn')::date,c.reported_on) AS reported_on,
      COALESCE((c.public_record->>'closedOn')::date,c.closed_on) AS closed_on
    FROM public.claim_case c WHERE c.batch_id=active_batch
      AND ((active_date_basis='reported' AND c.reported_on BETWEEN p_start AND p_end)
        OR (active_date_basis='closed' AND (c.closed_on BETWEEN p_start AND p_end
          OR (c.closed_on IS NULL AND c.closed_window_start>=p_start AND c.closed_window_end_exclusive<=p_end+1)
          OR (c.closed_on IS NULL AND c.closed_window_start IS NULL AND p_start=earliest AND p_end=latest))))
      AND (p_type='all' OR c.claim_type=p_type)
      AND (p_province IS NULL OR c.province_code=p_province)
      AND (p_city IS NULL OR c.city_code=p_city)
      AND (p_district IS NULL OR c.district_code=p_district)
      AND (NOT p_unallocated OR CASE WHEN p_city IS NOT NULL OR p_district IS NOT NULL THEN c.district_code
                                      WHEN p_province IS NOT NULL AND NOT p_direct_province THEN c.city_code
                                      ELSE c.province_code END IS NULL)
      AND (c.province_code IS NULL OR c.province_code IN ('110000','120000','130000','140000','150000','210000','220000','230000','310000','320000','330000','340000','350000','360000','370000','410000','420000','430000','440000','450000','460000','500000','510000','520000','530000','540000','610000','620000','630000','640000','650000'))
  )
  SELECT COUNT(*)::bigint,CASE WHEN p_include_amount AND amount_approved THEN SUM(amount_minor)::numeric END,
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',display_id,'type',claim_type,'activityType',COALESCE(activity_type,''),'occurredOn',occurred_on,
      'reportedOn',reported_on,'closedOn',closed_on,'provinceCode',province_code,'cityCode',city_code,
      'districtCode',district_code,'regionCode',CASE WHEN p_city IS NOT NULL OR p_district IS NOT NULL THEN district_code
        WHEN p_province IS NOT NULL AND NOT p_direct_province THEN city_code ELSE province_code END,
      'paidFen',CASE WHEN p_include_amount AND amount_approved THEN amount_minor END)
      ORDER BY CASE WHEN p_include_amount AND amount_approved THEN amount_minor END DESC NULLS LAST,display_id)
      FROM (SELECT * FROM filtered ORDER BY CASE WHEN p_include_amount AND amount_approved THEN amount_minor END DESC NULLS LAST,display_id
        OFFSET ((p_page-1)*p_page_size) LIMIT p_page_size) page_rows),'[]'::jsonb)
  FROM filtered;
END;
$function$;

CREATE OR REPLACE FUNCTION reject_claim_source_record_update()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.batch_id, NEW.source_row, NEW.source_id, NEW.source_system, NEW.scope, NEW.source_data, NEW.issues)
       IS DISTINCT FROM
     ROW(OLD.batch_id, OLD.source_row, OLD.source_id, OLD.source_system, OLD.scope, OLD.source_data, OLD.issues) THEN
    RAISE EXCEPTION 'Imported claim source records and issue findings are immutable; stage a new batch to correct source data';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS claim_source_record_immutable ON claim_source_record;
CREATE TRIGGER claim_source_record_immutable BEFORE UPDATE ON claim_source_record
  FOR EACH ROW EXECUTE FUNCTION reject_claim_source_record_update();

CREATE OR REPLACE FUNCTION reject_released_claim_batch_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_batch TEXT;
  new_batch TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_batch := OLD.batch_id; END IF;
  IF TG_OP <> 'DELETE' THEN new_batch := NEW.batch_id; END IF;
  IF EXISTS (SELECT 1 FROM claim_batch_release WHERE batch_id = old_batch)
     OR EXISTS (SELECT 1 FROM claim_batch_release WHERE batch_id = new_batch) THEN
    RAISE EXCEPTION 'Released claim batches are immutable; stage a new batch to make corrections';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS claim_source_record_released_immutable ON claim_source_record;
CREATE TRIGGER claim_source_record_released_immutable BEFORE INSERT OR UPDATE OR DELETE ON claim_source_record
  FOR EACH ROW EXECUTE FUNCTION reject_released_claim_batch_mutation();
DROP TRIGGER IF EXISTS claim_case_released_immutable ON claim_case;
DROP TRIGGER IF EXISTS claim_released_case_immutable ON claim_case;
CREATE TRIGGER claim_case_released_immutable BEFORE INSERT OR UPDATE OR DELETE ON claim_case
  FOR EACH ROW EXECUTE FUNCTION reject_released_claim_batch_mutation();

REVOKE ALL ON claim_identity, claim_source_record, claim_case, claim_import_batch,
  claim_current_batch, claim_batch_release, claim_batch_activation, claim_review_decision, claim_operation_lock FROM PUBLIC;
DO $$ BEGIN CREATE ROLE claims_api NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
REVOKE ALL ON FUNCTION claim_public_summary(date, date, text, text, text, boolean, boolean, text, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION claim_public_cases(date, date, text, text, text, text, boolean, boolean, integer, integer, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_public_summary(date, date, text, text, text, boolean, boolean, text, text, boolean) TO claims_api;
GRANT EXECUTE ON FUNCTION claim_public_cases(date, date, text, text, text, text, boolean, boolean, integer, integer, boolean, text) TO claims_api;
