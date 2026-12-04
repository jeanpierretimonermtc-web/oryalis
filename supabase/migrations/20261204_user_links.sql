-- MY-LINKS-1 — « Mes liens » : un seul endroit pour tous les liens personnels d'un utilisateur
-- (réseaux sociaux, site, prise de RDV, et par marque : commande, inscription partenaire, catalogue).
--   Un lien = une ligne. brand_id NULL = lien général ; sinon lien propre à une marque
--   (supprimé avec la marque). Ajouter un type de lien plus tard = une valeur de plus dans le CHECK.
--   Recopie site web et LinkedIn du profil (profiles.website / linkedin_url), sans les effacer.

CREATE TABLE IF NOT EXISTS public.user_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  brand_id uuid,
  kind text NOT NULL CHECK (kind IN (
    'instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'whatsapp',
    'website', 'booking', 'order', 'signup', 'catalog', 'other'
  )),
  url text NOT NULL CHECK (url ~* '^https?://[^\s]+$' AND char_length(url) <= 500),
  label text CHECK (label IS NULL OR char_length(label) <= 80),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_links_brand_fkey FOREIGN KEY (brand_id, user_id)
    REFERENCES public.brands(id, user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS user_links_user_idx ON public.user_links (user_id, brand_id, position);

ALTER TABLE public.user_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_links_user_policy ON public.user_links;
CREATE POLICY user_links_user_policy ON public.user_links
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Aucun accès anonyme (lecture publique éventuelle plus tard via une fonction dédiée).
REVOKE ALL ON public.user_links FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_links TO authenticated;

-- Reprise de l'existant (idempotente) : site web et LinkedIn du profil.
INSERT INTO public.user_links (user_id, kind, url, position)
SELECT p.id, 'website',
  CASE WHEN trim(p.website) ~* '^https?://' THEN trim(p.website) ELSE 'https://' || trim(p.website) END, 0
FROM public.profiles p
WHERE trim(coalesce(p.website, '')) ~ '^[^\s]+\.[^\s]+$'
  AND NOT EXISTS (SELECT 1 FROM public.user_links l WHERE l.user_id = p.id AND l.kind = 'website' AND l.brand_id IS NULL);

INSERT INTO public.user_links (user_id, kind, url, position)
SELECT p.id, 'linkedin',
  CASE WHEN trim(p.linkedin_url) ~* '^https?://' THEN trim(p.linkedin_url) ELSE 'https://' || trim(p.linkedin_url) END, 0
FROM public.profiles p
WHERE trim(coalesce(p.linkedin_url, '')) ~ '^[^\s]+\.[^\s]+$'
  AND NOT EXISTS (SELECT 1 FROM public.user_links l WHERE l.user_id = p.id AND l.kind = 'linkedin' AND l.brand_id IS NULL);

NOTIFY pgrst, 'reload schema';
