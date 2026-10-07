-- Branch status is the admin's again: a branch is active when added and changes only when an admin
-- changes it (offers no longer switch it on and off). The app still shows only branches with a live
-- offer (checked on every request in the Mobile API). A partner still follows its branches: active
-- with its first active branch, inactive ('no_branches') when it has none left (unless an admin made
-- it inactive).

-- Branches that were waiting for an offer become active
UPDATE partner_branches SET status = 'active', inactive_reason = NULL WHERE status <> 'active' AND inactive_reason = 'no_offers';

CREATE OR REPLACE FUNCTION sync_live_status(p_partner UUID DEFAULT NULL, OUT branches_changed INTEGER, OUT partners_changed INTEGER)
LANGUAGE plpgsql AS $$
DECLARE n INTEGER;
BEGIN
  branches_changed := 0;
  WITH has AS (
    SELECT p.id, p.status, p.inactive_reason,
           EXISTS (SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.status = 'active') AS has_branch
    FROM partners p WHERE p_partner IS NULL OR p.id = p_partner
  )
  UPDATE partners p
  SET status = CASE WHEN h.has_branch THEN 'active' ELSE 'inactive' END,
      inactive_reason = CASE WHEN h.has_branch THEN NULL ELSE 'no_branches' END,
      -- The first time it's active is when it joined ("new brands" in the app)
      joined_at = CASE WHEN h.has_branch THEN COALESCE(p.joined_at, now()) ELSE p.joined_at END
  FROM has h
  WHERE h.id = p.id
    AND ((h.status = 'active' AND NOT h.has_branch) OR (h.status <> 'active' AND h.inactive_reason = 'no_branches' AND h.has_branch));
  GET DIAGNOSTICS n = ROW_COUNT;
  partners_changed := n;
END;
$$;

SELECT * FROM sync_live_status();
