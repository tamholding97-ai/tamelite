-- Only for development
DROP INDEX IF EXISTS idx_qr_scans_open_card;
DROP INDEX IF EXISTS idx_qr_scans_open_claim;
ALTER TABLE qr_scans DROP COLUMN IF EXISTS release_reason, DROP COLUMN IF EXISTS released_at;
