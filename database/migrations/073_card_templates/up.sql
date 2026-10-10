-- Card templates: how the app draws a physical card type's card (dashboard "Card Design"). The card type's
-- artwork (card_front / card_back pictures) is the background; `layout` says where and how the holder's
-- name, card number and expiry go on the front and the QR on the back, on an 816 x 514 card (the app
-- scales it). Free card types have no physical card and no template.
-- `version` goes up whenever the layout or the artwork changes, so the app knows to redraw / download again.
CREATE TABLE card_templates (
  card_type_key  TEXT PRIMARY KEY REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  version        INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  layout         JSONB NOT NULL DEFAULT '{
    "canvas": { "width": 816, "height": 514 },
    "front": {
      "holderName": { "x": 57, "y": 263, "fontSize": 29.4, "letterSpacing": 3.3, "fontWeight": 600, "color": "#F7ECDE", "maxWidth": 560, "uppercase": true },
      "cardNumber": { "x": 57, "y": 320, "fontSize": 40.8, "letterSpacing": 4.9, "fontWeight": 600, "color": "#F7ECDE", "groupBy": 4 },
      "expiry":     { "x": 57, "y": 424, "fontSize": 26.1, "fontWeight": 600, "color": "#F7ECDE", "format": "MM/YY" }
    },
    "back": {
      "qr": { "x": 68, "y": 124, "size": 186, "background": "#FFFFFF", "cornerRadius": 18, "padding": 15 }
    }
  }'::jsonb,
  updated_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER card_templates_set_updated_at BEFORE UPDATE ON card_templates FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Every paid card type has a template (the default layout until the admin changes it)
INSERT INTO card_templates (card_type_key) SELECT key FROM card_types WHERE NOT is_free;

CREATE FUNCTION card_templates_for_paid_type() RETURNS trigger AS $$
BEGIN
  IF NOT NEW.is_free THEN
    INSERT INTO card_templates (card_type_key) VALUES (NEW.key) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER card_types_template AFTER INSERT OR UPDATE OF is_free ON card_types
  FOR EACH ROW EXECUTE FUNCTION card_templates_for_paid_type();

-- New or removed artwork: the template's version goes up
CREATE FUNCTION card_templates_artwork_changed() RETURNS trigger AS $$
BEGIN
  IF NEW.owner_type = 'card_type' AND NEW.purpose IN ('card_front', 'card_back') THEN
    UPDATE card_templates SET version = version + 1
    WHERE card_type_key = (SELECT key FROM card_types WHERE id = NEW.owner_id);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER attachments_card_artwork AFTER INSERT OR UPDATE OF status ON attachments
  FOR EACH ROW EXECUTE FUNCTION card_templates_artwork_changed();
