DROP TABLE IF EXISTS member_two_factor_backup_codes;
DROP INDEX IF EXISTS members_two_factor_challenge;
ALTER TABLE members
  DROP COLUMN IF EXISTS two_factor_changed_by,
  DROP COLUMN IF EXISTS two_factor_changed_at,
  DROP COLUMN IF EXISTS two_factor_challenge_context,
  DROP COLUMN IF EXISTS two_factor_challenge_expires_at,
  DROP COLUMN IF EXISTS two_factor_challenge_hash,
  DROP COLUMN IF EXISTS two_factor_locked_until,
  DROP COLUMN IF EXISTS two_factor_failed_since,
  DROP COLUMN IF EXISTS two_factor_failed_attempts,
  DROP COLUMN IF EXISTS two_factor_last_step,
  DROP COLUMN IF EXISTS two_factor_secret,
  DROP COLUMN IF EXISTS two_factor_enabled;
