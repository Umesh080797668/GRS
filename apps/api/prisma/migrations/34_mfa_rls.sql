-- MFA tables are used only by the API (table owner). Enabling RLS with no policy
-- denies every other role, including Supabase's anon and authenticated.
ALTER TABLE "mfa_factors" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "mfa_recovery_codes" ENABLE ROW LEVEL SECURITY;
