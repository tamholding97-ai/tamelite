-- Sub-categories menu: a sub-category only takes sub-sub-categories when this is on ("has its own
-- sub-categories"). Main (top-level) categories always can. Existing categories that already have
-- children keep them.
ALTER TABLE categories ADD COLUMN allows_children BOOLEAN NOT NULL DEFAULT false;
UPDATE categories c SET allows_children = true
WHERE c.parent_id IS NULL OR EXISTS (SELECT 1 FROM categories child WHERE child.parent_id = c.id);
