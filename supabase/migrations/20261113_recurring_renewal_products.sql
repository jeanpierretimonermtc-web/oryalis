-- Commande type des échéances suivantes d'un abonnement (ex. Zinzino : 1er mois avec test plus
-- cher, mois suivants moins chers). Tableau de lignes { product_id?, name, qty, price? }.
-- NULL : comportement inchangé, la dernière commande du programme sert de modèle.

ALTER TABLE public.recurring_programs
  ADD COLUMN IF NOT EXISTS renewal_products jsonb;

ALTER TABLE public.recurring_programs
  DROP CONSTRAINT IF EXISTS recurring_programs_renewal_products_array;
ALTER TABLE public.recurring_programs
  ADD CONSTRAINT recurring_programs_renewal_products_array
  CHECK (renewal_products IS NULL OR jsonb_typeof(renewal_products) = 'array');
