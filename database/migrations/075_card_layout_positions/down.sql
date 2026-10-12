-- The earlier default (layouts already saved keep their positions)
ALTER TABLE card_templates ALTER COLUMN layout SET DEFAULT '{
  "canvas": { "width": 816, "height": 514 },
  "front": {
    "holderName": { "x": 57, "y": 263, "fontSize": 29.4, "letterSpacing": 3.3, "fontWeight": 600, "color": "#F7ECDE", "maxWidth": 560, "uppercase": true },
    "cardNumber": { "x": 57, "y": 320, "fontSize": 40.8, "letterSpacing": 4.9, "fontWeight": 600, "color": "#F7ECDE", "groupBy": 4 },
    "expiry":     { "x": 57, "y": 424, "fontSize": 26.1, "fontWeight": 600, "color": "#F7ECDE", "format": "MM/YY" }
  },
  "back": {
    "qr": { "x": 68, "y": 124, "size": 186, "background": "#FFFFFF", "cornerRadius": 18, "padding": 15 }
  }
}'::jsonb;
