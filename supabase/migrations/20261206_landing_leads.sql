-- LANDING-LEADS-1 — Schéma B : une landing externe envoie les coordonnées d'un visiteur à Oryalis
-- (via la fonction serveur Vercel api/landing-lead.js), qui crée le contact chez le bon conseiller.
--   • La landing est le lien « landing » d'une marque dans « Mes liens » (user_links) : son domaine est
--     le seul site autorisé, la marque du lien est celle du contact.
--   • lead_code : code de liaison aléatoire, généré par Oryalis, transmis au gestionnaire de la landing.
--     C'est lui (jamais le « ?p= » de la landing) qui désigne le conseiller destinataire.
--   • submit_landing_lead : réservée à service_role (appelée uniquement par la fonction serveur).
--   • La page /p/ et submit_public_lead ne changent pas.

-- 1. Liens « landing » : réception des prospects
ALTER TABLE public.user_links ADD COLUMN IF NOT EXISTS accepts_leads boolean NOT NULL DEFAULT false;
ALTER TABLE public.user_links ADD COLUMN IF NOT EXISTS lead_code text;
ALTER TABLE public.user_links ADD COLUMN IF NOT EXISTS last_lead_at timestamptz;

ALTER TABLE public.user_links DROP CONSTRAINT IF EXISTS user_links_lead_code_check;
ALTER TABLE public.user_links ADD CONSTRAINT user_links_lead_code_check
  CHECK (lead_code IS NULL OR lead_code ~ '^ol_[0-9a-f]{32}$');
ALTER TABLE public.user_links DROP CONSTRAINT IF EXISTS user_links_accepts_leads_check;
ALTER TABLE public.user_links ADD CONSTRAINT user_links_accepts_leads_check
  CHECK (NOT accepts_leads OR (kind = 'landing' AND brand_id IS NOT NULL AND lead_code IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS user_links_lead_code_uidx ON public.user_links (lead_code) WHERE lead_code IS NOT NULL;

-- Nouveau code (ou régénération) : RLS appliquée, un utilisateur ne touche que ses liens.
CREATE OR REPLACE FUNCTION public.rotate_landing_lead_code(p_link_id uuid)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  UPDATE public.user_links
     SET lead_code = 'ol_' || replace(gen_random_uuid()::text, '-', ''), updated_at = now()
   WHERE id = p_link_id AND kind = 'landing' AND brand_id IS NOT NULL
  RETURNING lead_code
$$;
REVOKE ALL ON FUNCTION public.rotate_landing_lead_code(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rotate_landing_lead_code(uuid) TO authenticated;

-- 2. Demandes : une demande vient d'une page prospect OU d'une landing
ALTER TABLE public.lead_submissions ALTER COLUMN form_id DROP NOT NULL;
ALTER TABLE public.lead_submissions ADD COLUMN IF NOT EXISTS link_id uuid REFERENCES public.user_links(id) ON DELETE SET NULL;
ALTER TABLE public.lead_submissions ADD COLUMN IF NOT EXISTS provenance text;
ALTER TABLE public.lead_submissions ADD COLUMN IF NOT EXISTS intent text;
ALTER TABLE public.lead_submissions ADD COLUMN IF NOT EXISTS visitor_hash text;
ALTER TABLE public.lead_submissions DROP CONSTRAINT IF EXISTS lead_submissions_tags_check;
ALTER TABLE public.lead_submissions ADD CONSTRAINT lead_submissions_tags_check
  CHECK ((provenance IS NULL OR provenance ~ '^[a-z0-9-]{1,40}$') AND (intent IS NULL OR intent ~ '^[a-z0-9-]{1,40}$'));
CREATE INDEX IF NOT EXISTS lead_submissions_link_created_idx ON public.lead_submissions (link_id, created_at DESC) WHERE link_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS lead_submissions_visitor_created_idx ON public.lead_submissions (visitor_hash, created_at DESC) WHERE visitor_hash IS NOT NULL;

-- 3. Contacts : provenance et intention visibles par le conseiller (le champ libre « source » n'est pas touché)
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS lead_provenance text;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS lead_intent text;
ALTER TABLE public.clients DROP CONSTRAINT IF EXISTS clients_lead_tags_check;
ALTER TABLE public.clients ADD CONSTRAINT clients_lead_tags_check
  CHECK ((lead_provenance IS NULL OR lead_provenance ~ '^[a-z0-9-]{1,40}$') AND (lead_intent IS NULL OR lead_intent ~ '^[a-z0-9-]{1,40}$'));

-- 4. Porte d'entrée (réservée au serveur)
CREATE OR REPLACE FUNCTION public.submit_landing_lead(
  p_code text, p_origin text, p_visitor_hash text,
  p_full_name text, p_email text, p_phone text, p_message text, p_consent boolean,
  p_provenance text, p_intent text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_link public.user_links%ROWTYPE;
  v_name text := left(trim(coalesce(p_full_name, '')), 120);
  v_email text := nullif(lower(left(trim(coalesce(p_email, '')), 200)), '');
  v_phone text := nullif(left(trim(coalesce(p_phone, '')), 40), '');
  v_message text := nullif(left(trim(coalesce(p_message, '')), 2000), '');
  v_provenance text := CASE WHEN p_provenance ~ '^[a-z0-9-]{1,40}$' THEN p_provenance END;
  v_intent text := CASE WHEN p_intent ~ '^[a-z0-9-]{1,40}$' THEN p_intent END;
  v_link_host text;
  v_origin_host text;
  v_existing public.lead_submissions%ROWTYPE;
  v_submission uuid;
  v_client uuid;
  v_brand_name text;
  v_locale text;
BEGIN
  SELECT * INTO v_link FROM public.user_links
   WHERE lead_code = p_code AND kind = 'landing' AND accepts_leads AND brand_id IS NOT NULL;
  IF v_link.id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_NOT_FOUND';
  END IF;

  -- Le site d'origine doit être le domaine exact du lien landing.
  v_link_host := lower(substring(v_link.url from '^https?://([^/:?#]+)'));
  v_origin_host := lower(substring(coalesce(p_origin, '') from '^https://([^/:?#]+)'));
  IF v_origin_host IS NULL OR v_origin_host <> v_link_host THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_ORIGIN_REFUSED';
  END IF;

  IF char_length(v_name) < 2 OR (v_email IS NULL AND v_phone IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_INVALID';
  END IF;
  IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_INVALID_EMAIL';
  END IF;
  IF NOT coalesce(p_consent, false) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_CONSENT_REQUIRED';
  END IF;

  -- Limites : 30 demandes par heure et par landing, 5 par heure et par visiteur.
  IF (SELECT count(*) FROM public.lead_submissions WHERE link_id = v_link.id AND created_at > now() - interval '1 hour') >= 30
     OR (p_visitor_hash IS NOT NULL AND (SELECT count(*) FROM public.lead_submissions WHERE visitor_hash = p_visitor_hash AND created_at > now() - interval '1 hour') >= 5) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_RATE_LIMIT';
  END IF;

  -- Doublon du jour (même personne, même conseiller) : mise à jour, pas de second contact.
  SELECT * INTO v_existing FROM public.lead_submissions
   WHERE link_id = v_link.id AND created_at > now() - interval '1 day'
     AND ((v_email IS NOT NULL AND email = v_email) OR (v_phone IS NOT NULL AND phone = v_phone))
   ORDER BY created_at DESC LIMIT 1;
  IF v_existing.id IS NOT NULL THEN
    UPDATE public.lead_submissions
       SET intent = coalesce(v_intent, intent), message = coalesce(v_message, message)
     WHERE id = v_existing.id;
    IF v_existing.client_id IS NOT NULL THEN
      UPDATE public.clients SET lead_intent = coalesce(v_intent, lead_intent) WHERE id = v_existing.client_id;
      IF v_message IS NOT NULL THEN
        INSERT INTO public.notes (client_id, user_id, content) VALUES (v_existing.client_id, v_link.user_id, v_message);
      END IF;
    END IF;
    UPDATE public.user_links SET last_lead_at = now() WHERE id = v_link.id;
    RETURN 'ok';
  END IF;

  INSERT INTO public.lead_submissions (link_id, user_id, full_name, email, phone, message, consent, provenance, intent, visitor_hash)
  VALUES (v_link.id, v_link.user_id, v_name, v_email, v_phone, v_message, true, v_provenance, v_intent, p_visitor_hash)
  RETURNING id INTO v_submission;
  UPDATE public.user_links SET last_lead_at = now() WHERE id = v_link.id;

  SELECT name INTO v_brand_name FROM public.brands WHERE id = v_link.brand_id;
  SELECT coalesce(locale, 'fr') INTO v_locale FROM public.profiles WHERE id = v_link.user_id;

  -- Création du contact. Seule la limite du plan Gratuit est tolérée : la demande reste « en attente »
  -- (rien n'est perdu) ; toute autre erreur remonte et annule l'envoi.
  BEGIN
    INSERT INTO public.clients (user_id, full_name, first_name, email, phone, source, contact_role, pipeline_stage,
                                inscription_date, tracking_consent_at, lead_provenance, lead_intent)
    VALUES (
      v_link.user_id, v_name,
      CASE WHEN position(' ' IN v_name) > 0 THEN split_part(v_name, ' ', 1) ELSE NULL END,
      v_email, v_phone, 'Landing page', ARRAY['prospect'], 'new_lead', current_date, now(), v_provenance, v_intent
    )
    RETURNING id INTO v_client;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'CONTACT_QUOTA_REACHED' THEN
      RETURN 'ok';
    END IF;
    RAISE;
  END;

  INSERT INTO public.client_brands (user_id, client_id, brand_id, source, source_at)
  VALUES (v_link.user_id, v_client, v_link.brand_id, 'lead_page', now())
  ON CONFLICT DO NOTHING;
  IF v_message IS NOT NULL THEN
    INSERT INTO public.notes (client_id, user_id, content) VALUES (v_client, v_link.user_id, v_message);
  END IF;
  INSERT INTO public.followups (client_id, user_id, title, due_date, done)
  VALUES (
    v_client, v_link.user_id,
    CASE WHEN v_locale LIKE 'fr%'
      THEN 'Nouveau prospect ' || coalesce(v_brand_name, '') || ' via ta landing : ' || v_name || coalesce(' (' || v_intent || ')', '')
      ELSE 'New ' || coalesce(v_brand_name, '') || ' prospect from your landing page: ' || v_name || coalesce(' (' || v_intent || ')', '')
    END,
    current_date, false
  );

  UPDATE public.lead_submissions SET client_id = v_client, status = 'created' WHERE id = v_submission;
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.submit_landing_lead(text, text, text, text, text, text, text, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_landing_lead(text, text, text, text, text, text, text, boolean, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
