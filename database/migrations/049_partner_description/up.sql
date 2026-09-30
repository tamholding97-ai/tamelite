-- A partner's description (the "Description" on its place page in the app), in English and Arabic.
ALTER TABLE partners
  ADD COLUMN description_en TEXT NOT NULL DEFAULT '' CHECK (char_length(description_en) <= 2000),
  ADD COLUMN description_ar TEXT NOT NULL DEFAULT '' CHECK (char_length(description_ar) <= 2000);
