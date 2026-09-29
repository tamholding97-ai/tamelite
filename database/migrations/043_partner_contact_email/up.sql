-- Contact email for partners and their branches (the offer page's "Call" section shows the
-- branch's phone and email, or the partner's when the branch has none).
ALTER TABLE partners ADD COLUMN email TEXT CHECK (email IS NULL OR (char_length(email) <= 254 AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
ALTER TABLE partner_branches ADD COLUMN email TEXT CHECK (email IS NULL OR (char_length(email) <= 254 AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
