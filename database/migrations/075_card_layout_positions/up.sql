-- The card layout's default positions follow the card designs: the holder's name, card number and expiry
-- 3 further right (x 60), and the QR on the back in the square the designs leave for it (x 68, y 155,
-- 144 wide, corner 10, padding 12). Every card type's layout takes these positions too (its colours and
-- fonts stay); its version goes up so the app redraws the card.
ALTER TABLE card_templates ALTER COLUMN layout SET DEFAULT '{
  "canvas": { "width": 816, "height": 514 },
  "front": {
    "holderName": { "x": 60, "y": 263, "fontSize": 29.4, "letterSpacing": 3.3, "fontWeight": 600, "color": "#F7ECDE", "maxWidth": 560, "uppercase": true },
    "cardNumber": { "x": 60, "y": 320, "fontSize": 40.8, "letterSpacing": 4.9, "fontWeight": 600, "color": "#F7ECDE", "groupBy": 4 },
    "expiry":     { "x": 60, "y": 424, "fontSize": 26.1, "fontWeight": 600, "color": "#F7ECDE", "format": "MM/YY" }
  },
  "back": {
    "qr": { "x": 68, "y": 155, "size": 144, "background": "#FFFFFF", "cornerRadius": 10, "padding": 12 }
  }
}'::jsonb;

UPDATE card_templates SET
  layout = jsonb_set(jsonb_set(jsonb_set(jsonb_set(layout,
    '{front,holderName,x}', '60'),
    '{front,cardNumber,x}', '60'),
    '{front,expiry,x}', '60'),
    '{back,qr}', (layout #> '{back,qr}') || '{"x": 68, "y": 155, "size": 144, "cornerRadius": 10, "padding": 12}'::jsonb),
  version = version + 1;
