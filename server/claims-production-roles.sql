DO $$ BEGIN CREATE ROLE claims_api NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE claims_importer NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE claims_releaser NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE claims_reviewer NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Create separate LOGIN users in the approved secret manager workflow and grant
-- exactly one group role to each service identity; never share the owner account.
