-- One scan at a time per QR: while a scan is waiting for Confirm (5 minutes), the same QR can't be
-- scanned again on another phone (result 'qr_in_use'). The staff can cancel a scan to free the QR.
ALTER TABLE qr_scans
  ADD COLUMN released_at TIMESTAMPTZ,
  ADD COLUMN release_reason TEXT CHECK (release_reason IN ('cancelled'));
-- Finding the scan in progress for a QR
CREATE INDEX idx_qr_scans_open_claim ON qr_scans (claim_id) WHERE result = 'ok' AND used_at IS NULL AND released_at IS NULL;
CREATE INDEX idx_qr_scans_open_card ON qr_scans (member_qr_id) WHERE result = 'ok' AND used_at IS NULL AND released_at IS NULL;
