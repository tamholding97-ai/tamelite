-- The category moves from the offer to the place: a partner has a category (e.g. Food &
-- Beverages), and each branch the partner's category or a sub-category of it (e.g. Restaurants ›
-- Fine dining). An offer shows in the categories of the branches it can be used at (the partner's
-- category when it has no branches). offers.category_id is kept (never removed) but no longer used.
ALTER TABLE partners ADD COLUMN category_id UUID REFERENCES categories(id) ON DELETE RESTRICT;
ALTER TABLE partner_branches ADD COLUMN category_id UUID REFERENCES categories(id) ON DELETE RESTRICT;
CREATE INDEX idx_partners_category ON partners (category_id);
CREATE INDEX idx_partner_branches_category ON partner_branches (category_id);

-- Existing partners: the main category of the categories their offers were in (the most used one)
WITH RECURSIVE up AS (
  SELECT id AS category_id, id AS at, parent_id FROM categories
  UNION ALL
  SELECT up.category_id, c.id, c.parent_id FROM up JOIN categories c ON c.id = up.parent_id
),
root AS (SELECT category_id, at AS root_id FROM up WHERE parent_id IS NULL),
ranked AS (
  SELECT o.partner_id, r.root_id, count(*) AS n,
         row_number() OVER (PARTITION BY o.partner_id ORDER BY count(*) DESC, r.root_id) AS pos
  FROM offers o JOIN root r ON r.category_id = o.category_id
  GROUP BY o.partner_id, r.root_id
)
UPDATE partners p SET category_id = ranked.root_id FROM ranked WHERE ranked.partner_id = p.id AND ranked.pos = 1;

-- Existing branches: their partner's category
UPDATE partner_branches b SET category_id = p.category_id FROM partners p WHERE p.id = b.partner_id AND b.category_id IS NULL;

ALTER TABLE offers ALTER COLUMN category_id DROP NOT NULL;
COMMENT ON COLUMN offers.category_id IS 'Not used since 044: an offer is in the categories of its branches (or its partner)';
