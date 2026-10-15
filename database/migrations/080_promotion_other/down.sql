-- Only for development: "Other" promotions are deleted (their pictures stay as attachments)
DELETE FROM partner_promotions WHERE partner_id IS NULL;
ALTER TABLE partner_promotions DROP CONSTRAINT partner_promotions_partner_or_other;
ALTER TABLE partner_promotions DROP COLUMN link_url, DROP COLUMN title_ar, DROP COLUMN title_en;
ALTER TABLE partner_promotions ALTER COLUMN partner_id SET NOT NULL;
