-- An offer's price for each card type. The offer keeps one original price (offers.original_price);
-- each card type the offer is for (is_active) gets its own discount, entered either as a percent ('percent') or as
-- the price to pay ('price'); both values are kept (the other one worked out). A card type without a
-- row isn't included: its members see the offer locked, with the card types that have it.
-- offers.offer_price keeps the best (lowest) of them, for lists, sorting and notifications.
CREATE TABLE offer_card_prices (
  offer_id          UUID NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  card_type_key     TEXT NOT NULL REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  discount_kind     TEXT NOT NULL DEFAULT 'price' CHECK (discount_kind IN ('percent', 'price')),
  -- Both null when the offer has no prices (e.g. "Buy 1 get 1"): the card type is just included
  discount_percent  NUMERIC(5, 2) CHECK (discount_percent BETWEEN 0 AND 100),
  offer_price       NUMERIC(10, 2) CHECK (offer_price >= 0),
  -- false: the card type was taken off this offer (kept, never deleted)
  is_active         BOOLEAN NOT NULL DEFAULT true,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (offer_id, card_type_key)
);
CREATE INDEX idx_offer_card_prices_card ON offer_card_prices (card_type_key);
CREATE TRIGGER offer_card_prices_set_updated_at BEFORE UPDATE ON offer_card_prices FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Existing offers: every active card type, at the offer's one price (nothing changes for members)
INSERT INTO offer_card_prices (offer_id, card_type_key, discount_kind, discount_percent, offer_price)
SELECT o.id, t.key, 'price',
       CASE WHEN o.original_price > 0 AND o.offer_price IS NOT NULL THEN round((1 - o.offer_price / o.original_price) * 100, 2) END,
       o.offer_price
FROM offers o CROSS JOIN card_types t
WHERE t.is_active
ON CONFLICT DO NOTHING;
