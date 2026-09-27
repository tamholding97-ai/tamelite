-- Support email is hello@tamelite.com. Only replaces the old default (a typo); an address a super
-- admin chose in General Settings is kept.
UPDATE settings SET support_email = 'hello@tamelite.com' WHERE support_email = 'support@temelite.com';
UPDATE settings SET organization_name = 'TAM Elite' WHERE organization_name = 'Temelite';
