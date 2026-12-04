-- MY-LINKS-2 — nouveau type de lien « landing » : la landing page personnelle d'un conseiller pour une
-- marque (ex. https://…pages.dev/?p=prenom-nom#formules). Servira aussi de point de départ au schéma B
-- (landing connectée). Seul le CHECK des types change.

ALTER TABLE public.user_links DROP CONSTRAINT IF EXISTS user_links_kind_check;
ALTER TABLE public.user_links ADD CONSTRAINT user_links_kind_check CHECK (kind IN (
  'instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'whatsapp',
  'website', 'booking', 'order', 'landing', 'signup', 'catalog', 'other'
));

NOTIFY pgrst, 'reload schema';
