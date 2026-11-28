-- Clôture d'un RDV : précisions des deux questions du résultat (côté produits / devenir
-- partenaire), enregistrées quelle que soit la réponse retenue comme résultat principal.
-- Colonnes additives, valeurs par défaut neutres : les RDV existants ne changent pas.

ALTER TABLE public.appointment_business_context
  ADD COLUMN IF NOT EXISTS product_purchase_type text,
  ADD COLUMN IF NOT EXISTS product_interests text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS product_interest_other text,
  ADD COLUMN IF NOT EXISTS partner_interests text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS partner_interest_other text;

ALTER TABLE public.appointment_business_context
  DROP CONSTRAINT IF EXISTS appointment_business_context_purchase_type_check,
  ADD CONSTRAINT appointment_business_context_purchase_type_check
    CHECK (product_purchase_type IS NULL OR product_purchase_type IN ('simple', 'subscription', 'member'));

ALTER TABLE public.appointment_business_context
  DROP CONSTRAINT IF EXISTS appointment_business_context_product_interests_check,
  ADD CONSTRAINT appointment_business_context_product_interests_check
    CHECK (product_interests <@ ARRAY['product', 'product_range', 'subscription', 'member_account', 'sample', 'other']::text[]);

ALTER TABLE public.appointment_business_context
  DROP CONSTRAINT IF EXISTS appointment_business_context_partner_interests_check,
  ADD CONSTRAINT appointment_business_context_partner_interests_check
    CHECK (partner_interests <@ ARRAY['extra_income', 'main_activity', 'build_team', 'discover', 'other']::text[]);

ALTER TABLE public.appointment_business_context
  DROP CONSTRAINT IF EXISTS appointment_business_context_interest_other_length,
  ADD CONSTRAINT appointment_business_context_interest_other_length
    CHECK (char_length(coalesce(product_interest_other, '')) <= 120 AND char_length(coalesce(partner_interest_other, '')) <= 120);
