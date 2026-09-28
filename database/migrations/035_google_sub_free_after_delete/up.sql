-- A Google account is linked to one member at a time, among members who haven't deleted their
-- account (like email and mobile number): someone who deleted their account can sign in with the
-- same Google account again and gets a new membership. The deleted row keeps its Google ID.
ALTER TABLE members DROP CONSTRAINT members_google_sub_key;
CREATE UNIQUE INDEX members_google_sub_unique ON members (google_sub)
  WHERE google_sub IS NOT NULL AND status <> 'deleted';
