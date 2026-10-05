-- Only for development
UPDATE card_types SET priority = (SELECT max(priority) + 1 FROM card_types) - priority;
