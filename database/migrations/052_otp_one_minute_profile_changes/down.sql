-- Only for development: fails while change_phone / change_email codes or erased hashes exist
ALTER TABLE member_otps DROP COLUMN checked_at;
ALTER TABLE member_otps ALTER COLUMN code_hash SET NOT NULL;
ALTER TABLE member_otps DROP CONSTRAINT member_otps_purpose_check;
ALTER TABLE member_otps ADD CONSTRAINT member_otps_purpose_check CHECK (purpose IN ('register', 'login', 'reset_password'));
