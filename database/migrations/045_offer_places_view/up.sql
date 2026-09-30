-- Where an offer can be used, and so which categories it's in: one row per branch it's valid at
-- (all the partner's branches, or the chosen ones) with the branch's category (the partner's when the
-- branch has none), and - for an offer valid at all branches of a partner with no open branch - one
-- row with the partner's category. Both APIs read offers by category through this view.
CREATE VIEW offer_places AS
SELECT o.id AS offer_id, b.id AS branch_id, COALESCE(b.category_id, p.category_id) AS category_id, (b.status = 'active') AS is_open
FROM offers o
JOIN partners p ON p.id = o.partner_id
JOIN partner_branches b ON b.partner_id = o.partner_id
WHERE o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = b.id)
UNION ALL
SELECT o.id, NULL, p.category_id, true
FROM offers o
JOIN partners p ON p.id = o.partner_id
WHERE o.all_branches AND NOT EXISTS (SELECT 1 FROM partner_branches b WHERE b.partner_id = o.partner_id AND b.status = 'active');
