-- Promotions not for a partner ("Other" in the partner choice): a TAM Elite announcement, an event, a
-- seasonal banner. No partner, so a title (English and Arabic) is shown instead of the partner's name,
-- and an optional link is opened on tap (no link: nothing opens). Partner promotions don't change.

ALTER TABLE partner_promotions ALTER COLUMN partner_id DROP NOT NULL;
ALTER TABLE partner_promotions
  ADD COLUMN title_en  TEXT CHECK (char_length(trim(title_en)) BETWEEN 1 AND 80),
  ADD COLUMN title_ar  TEXT CHECK (char_length(trim(title_ar)) BETWEEN 1 AND 80),
  ADD COLUMN link_url  TEXT CHECK (link_url ~ '^https://' AND char_length(link_url) <= 500);
-- A partner promotion has a partner and none of these; an "Other" one has both titles
ALTER TABLE partner_promotions ADD CONSTRAINT partner_promotions_partner_or_other CHECK (
  (partner_id IS NOT NULL AND title_en IS NULL AND title_ar IS NULL AND link_url IS NULL)
  OR (partner_id IS NULL AND title_en IS NOT NULL AND title_ar IS NOT NULL)
);
