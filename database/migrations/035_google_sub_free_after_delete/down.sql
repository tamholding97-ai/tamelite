DROP INDEX IF EXISTS members_google_sub_unique;
-- Only possible while no Google ID is shared by a deleted and a current member
ALTER TABLE members ADD CONSTRAINT members_google_sub_key UNIQUE (google_sub);
