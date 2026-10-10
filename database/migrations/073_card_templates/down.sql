-- Only for development
DROP TRIGGER IF EXISTS attachments_card_artwork ON attachments;
DROP FUNCTION IF EXISTS card_templates_artwork_changed();
DROP TRIGGER IF EXISTS card_types_template ON card_types;
DROP FUNCTION IF EXISTS card_templates_for_paid_type();
DROP TABLE IF EXISTS card_templates;
