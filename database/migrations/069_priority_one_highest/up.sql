-- Card type priority now reads top-down: 1 = the HIGHEST card (top of the Card Types list), then 2, 3...
-- (it was 1 = the lowest). Existing priorities are flipped, so the order of the cards doesn't change.
-- Members upgrade towards 1. A card type added without a priority goes to the bottom (the lowest).
UPDATE card_types SET priority = (SELECT max(priority) + 1 FROM card_types) - priority;
