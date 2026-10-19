-- Every save of the Contact Support box (Help & Support in the dashboard), so a change can be seen and
-- put back. Starts with what's there now, so the first change can be undone too.
CREATE TABLE support_contact_changes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email       TEXT NOT NULL,
  title_en    TEXT NOT NULL,
  title_ar    TEXT NOT NULL,
  text_en     TEXT NOT NULL,
  text_ar     TEXT NOT NULL,
  tips_en     TEXT[] NOT NULL DEFAULT '{}',
  tips_ar     TEXT[] NOT NULL DEFAULT '{}',
  changed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_support_contact_changes_at ON support_contact_changes (changed_at DESC);

INSERT INTO support_contact_changes (email, title_en, title_ar, text_en, text_ar, tips_en, tips_ar, changed_by, changed_at)
SELECT email, title_en, title_ar, text_en, text_ar, tips_en, tips_ar, updated_by, updated_at FROM support_contact WHERE id = 1;
