-- Abonnements : produits « 1er mois seulement » retenus par marque, et produits propres à une
-- échéance (un mois exceptionnel, ex. re-test ou ajout ponctuel).
-- brands.first_month_products : noms de produits (libres) à ne pas reprendre les mois suivants.
-- recurring_program_occurrences.products : liste de lignes { name, qty, price, product_id? } ;
-- NULL = l'échéance reprend la commande des mois suivants du programme.

ALTER TABLE public.brands
  ADD COLUMN IF NOT EXISTS first_month_products text[] NOT NULL DEFAULT '{}';

ALTER TABLE public.brands
  DROP CONSTRAINT IF EXISTS brands_first_month_products_check,
  ADD CONSTRAINT brands_first_month_products_check
    CHECK (cardinality(first_month_products) <= 200);

ALTER TABLE public.recurring_program_occurrences
  ADD COLUMN IF NOT EXISTS products jsonb;

ALTER TABLE public.recurring_program_occurrences
  DROP CONSTRAINT IF EXISTS recurring_program_occurrences_products_array,
  ADD CONSTRAINT recurring_program_occurrences_products_array
    CHECK (products IS NULL OR (jsonb_typeof(products) = 'array' AND octet_length(products::text) <= 50000));
