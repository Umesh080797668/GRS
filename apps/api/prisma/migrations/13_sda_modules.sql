-- =============================================================================
-- GRS Database Migration 13: SDA (Level 3) modules
--   * Sampath Pethikada update form (DS profile, schools, vocational institutes)
--   * Annual monthly programme plan (Format 1 - monthly programme targets)
--   * Monthly activity log + upcoming programmes (shared table, kind-discriminated)
-- All rows are scoped by ds_id (the SDA's Divisional Secretariat).
-- =============================================================================

-- 1. DS-level profile (industries, self employment, population, GN count)
CREATE TABLE IF NOT EXISTS "sda_ds_profiles" (
  "id"                         UUID         NOT NULL DEFAULT gen_random_uuid(),
  "ds_id"                      UUID         NOT NULL,
  "data_updated_on"            DATE,
  "no_vocational_institute"    BOOLEAN      NOT NULL DEFAULT FALSE,
  "industries_lt_50"           INTEGER,
  "industries_50_100"          INTEGER,
  "industries_100_500"         INTEGER,
  "industries_gt_500"          INTEGER,
  "no_industries"              BOOLEAN      NOT NULL DEFAULT FALSE,
  "self_employment_opportunities" TEXT,
  "total_population"           INTEGER,
  "gn_division_count"          INTEGER,
  "updated_by"                 UUID,
  "created_at"                 TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"                 TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sda_ds_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sda_ds_profiles_ds_key" UNIQUE ("ds_id"),
  CONSTRAINT "sda_ds_profiles_ds_fk" FOREIGN KEY ("ds_id")
    REFERENCES "divisional_secretariats"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sda_ds_profiles_counts_chk" CHECK (
    COALESCE("industries_lt_50", 0) >= 0 AND COALESCE("industries_50_100", 0) >= 0 AND
    COALESCE("industries_100_500", 0) >= 0 AND COALESCE("industries_gt_500", 0) >= 0 AND
    COALESCE("total_population", 0) >= 0 AND COALESCE("gn_division_count", 0) >= 0
  ),
  -- Option 3.5 "no industries" excludes the four size buckets
  CONSTRAINT "sda_ds_profiles_no_industries_chk" CHECK (
    NOT "no_industries" OR (
      "industries_lt_50" IS NULL AND "industries_50_100" IS NULL AND
      "industries_100_500" IS NULL AND "industries_gt_500" IS NULL
    )
  )
);

-- 2. Schools in the DS division
CREATE TABLE IF NOT EXISTS "sda_schools" (
  "id"               UUID         NOT NULL DEFAULT gen_random_uuid(),
  "ds_id"            UUID         NOT NULL,
  "school_type"      VARCHAR(20)  NOT NULL,
  "name"             VARCHAR(255) NOT NULL,
  "medium"           VARCHAR(20)  NOT NULL,
  "up_to_ol"         BOOLEAN      NOT NULL DEFAULT FALSE,
  "up_to_al"         BOOLEAN      NOT NULL DEFAULT FALSE,
  "al_streams"       TEXT[]       NOT NULL DEFAULT '{}',
  "al_art_subjects"  VARCHAR(255),
  "al_vocational_subjects" VARCHAR(255),
  "students_grade_9"  INTEGER,
  "students_grade_10" INTEGER,
  "students_grade_11" INTEGER,
  "students_grade_12" INTEGER,
  "students_grade_13" INTEGER,
  "created_by"       UUID,
  "created_at"       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sda_schools_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sda_schools_ds_fk" FOREIGN KEY ("ds_id")
    REFERENCES "divisional_secretariats"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sda_schools_type_chk" CHECK ("school_type" IN ('government','private','semi_government')),
  CONSTRAINT "sda_schools_medium_chk" CHECK ("medium" IN
    ('sinhala','tamil','english','sinhala_tamil','tamil_english','sinhala_english','trilingual'))
);
CREATE INDEX IF NOT EXISTS "sda_schools_ds_idx" ON "sda_schools"("ds_id");

-- 3. Vocational institutes in the DS division
CREATE TABLE IF NOT EXISTS "sda_vocational_institutes" (
  "id"                  UUID         NOT NULL DEFAULT gen_random_uuid(),
  "ds_id"               UUID         NOT NULL,
  "institute_type"      VARCHAR(20)  NOT NULL,
  "name"                VARCHAR(255) NOT NULL,
  "tvec_reg_no"         VARCHAR(100),
  "medium"              VARCHAR(20)  NOT NULL,
  "dropouts_last_year"  INTEGER,
  "created_by"          UUID,
  "created_at"          TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"          TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sda_vocational_institutes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sda_vi_ds_fk" FOREIGN KEY ("ds_id")
    REFERENCES "divisional_secretariats"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sda_vi_type_chk" CHECK ("institute_type" IN ('government','private','semi_government','ngo')),
  CONSTRAINT "sda_vi_medium_chk" CHECK ("medium" IN
    ('sinhala','tamil','english','sinhala_tamil','tamil_english','sinhala_english','trilingual'))
);
CREATE INDEX IF NOT EXISTS "sda_vi_ds_idx" ON "sda_vocational_institutes"("ds_id");

CREATE TABLE IF NOT EXISTS "sda_vocational_courses" (
  "id"             UUID         NOT NULL DEFAULT gen_random_uuid(),
  "institute_id"   UUID         NOT NULL,
  "name"           VARCHAR(255) NOT NULL,
  "qualification"  VARCHAR(10)  NOT NULL,
  "language"       VARCHAR(10)  NOT NULL,
  "duration"       VARCHAR(100),
  "start_date"     DATE,
  "end_date"       DATE,
  "created_at"     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sda_vocational_courses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sda_vc_institute_fk" FOREIGN KEY ("institute_id")
    REFERENCES "sda_vocational_institutes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sda_vc_qual_chk" CHECK ("qualification" IN ('nvq','non_nvq')),
  CONSTRAINT "sda_vc_lang_chk" CHECK ("language" IN ('sinhala','tamil','english')),
  CONSTRAINT "sda_vc_dates_chk" CHECK ("start_date" IS NULL OR "end_date" IS NULL OR "end_date" >= "start_date")
);
CREATE INDEX IF NOT EXISTS "sda_vc_institute_idx" ON "sda_vocational_courses"("institute_id");

-- 4. Monthly programme plan (per DS / year / programme / month)
CREATE TABLE IF NOT EXISTS "sda_plan_entries" (
  "id"               UUID        NOT NULL DEFAULT gen_random_uuid(),
  "ds_id"            UUID        NOT NULL,
  "year"             INTEGER     NOT NULL,
  "month"            SMALLINT    NOT NULL,
  "programme_code"   VARCHAR(10) NOT NULL,
  "programmes_count" INTEGER     NOT NULL DEFAULT 0,
  "beneficiaries"    INTEGER,
  "updated_by"       UUID,
  "created_at"       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sda_plan_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sda_plan_entries_uniq" UNIQUE ("ds_id", "year", "month", "programme_code"),
  CONSTRAINT "sda_plan_ds_fk" FOREIGN KEY ("ds_id")
    REFERENCES "divisional_secretariats"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sda_plan_month_chk" CHECK ("month" BETWEEN 1 AND 12),
  CONSTRAINT "sda_plan_counts_chk" CHECK ("programmes_count" >= 0 AND COALESCE("beneficiaries", 0) >= 0)
);
CREATE INDEX IF NOT EXISTS "sda_plan_ds_year_idx" ON "sda_plan_entries"("ds_id", "year");

-- 5. Activities (done) and upcoming programmes (planned / cancelled)
CREATE TABLE IF NOT EXISTS "sda_programme_entries" (
  "id"                   UUID         NOT NULL DEFAULT gen_random_uuid(),
  "ds_id"                UUID         NOT NULL,
  "kind"                 VARCHAR(10)  NOT NULL,
  "entry_date"           DATE         NOT NULL,
  "entry_time"           VARCHAR(5),
  "programme_code"       VARCHAR(10)  NOT NULL,
  "beneficiaries_count"  INTEGER,
  "gn_id"                UUID,
  "school_id"            UUID,
  "place_text"           VARCHAR(255),
  "remarks"              TEXT,
  "status"               VARCHAR(10)  NOT NULL DEFAULT 'done',
  "cancellation_reason"  TEXT,
  "created_by"           UUID,
  "created_at"           TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"           TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sda_programme_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sda_pe_ds_fk" FOREIGN KEY ("ds_id")
    REFERENCES "divisional_secretariats"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sda_pe_gn_fk" FOREIGN KEY ("gn_id")
    REFERENCES "gn_divisions"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "sda_pe_school_fk" FOREIGN KEY ("school_id")
    REFERENCES "sda_schools"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "sda_pe_kind_chk" CHECK ("kind" IN ('activity','upcoming')),
  CONSTRAINT "sda_pe_status_chk" CHECK ("status" IN ('done','planned','cancelled')),
  CONSTRAINT "sda_pe_kind_status_chk" CHECK (
    ("kind" = 'activity' AND "status" = 'done') OR
    ("kind" = 'upcoming' AND "status" IN ('planned','cancelled'))
  ),
  CONSTRAINT "sda_pe_cancel_chk" CHECK (
    ("status" = 'cancelled' AND "cancellation_reason" IS NOT NULL AND length(btrim("cancellation_reason")) > 0) OR
    ("status" <> 'cancelled' AND "cancellation_reason" IS NULL)
  ),
  CONSTRAINT "sda_pe_benef_chk" CHECK (COALESCE("beneficiaries_count", 0) >= 0)
);
CREATE INDEX IF NOT EXISTS "sda_pe_ds_kind_date_idx" ON "sda_programme_entries"("ds_id", "kind", "entry_date");

-- 6. updated_at triggers
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['sda_ds_profiles','sda_schools','sda_vocational_institutes','sda_plan_entries','sda_programme_entries']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app.fn_set_updated_at()', t, t);
  END LOOP;
END $$;

-- 7. Row Level Security: SDA reads only own DS (API connects with a privileged role)
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['sda_ds_profiles','sda_schools','sda_plan_entries','sda_programme_entries']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "SDA read own DS" ON %I', t);
    EXECUTE format($p$CREATE POLICY "SDA read own DS" ON %I FOR SELECT TO authenticated
      USING (app.me() IS NOT NULL AND (app.current_user_role() = 'super_admin' OR (app.current_user_role() = 'sda' AND ds_id = app.current_ds_id())))$p$, t);
  END LOOP;
END $$;

ALTER TABLE sda_vocational_institutes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "SDA read own DS" ON sda_vocational_institutes;
CREATE POLICY "SDA read own DS" ON sda_vocational_institutes FOR SELECT TO authenticated
  USING (app.me() IS NOT NULL AND (app.current_user_role() = 'super_admin' OR (app.current_user_role() = 'sda' AND ds_id = app.current_ds_id())));

ALTER TABLE sda_vocational_courses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "SDA read own DS" ON sda_vocational_courses;
CREATE POLICY "SDA read own DS" ON sda_vocational_courses FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM sda_vocational_institutes i
    WHERE i.id = sda_vocational_courses.institute_id
      AND app.me() IS NOT NULL
      AND (app.current_user_role() = 'super_admin' OR (app.current_user_role() = 'sda' AND i.ds_id = app.current_ds_id()))
  ));
