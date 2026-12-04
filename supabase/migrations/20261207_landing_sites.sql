-- LANDING-LEADS-2 — Connexion automatique d'une landing (schéma B, sans code par conseiller).
--   • landing_sites : registre des landings, géré par l'owner. Chaque landing a une clé secrète
--     (seule son empreinte SHA-256 est stockée) que sa fonction serveur (Cloudflare) envoie à chaque demande.
--   • La landing désigne le conseiller par son « ?p= » ; Oryalis retrouve le lien « landing » enregistré
--     avec ce domaine et ce p (un seul compte par couple : premier arrivé, seul servi).
--   • Anti-usurpation : la landing transmet l'e-mail du conseiller (lu dans sa liste privée) ; il doit être
--     celui du compte Oryalis. Sinon la demande est gardée en attente et l'owner valide (ou refuse) le lien.
--   • Le mode « code de liaison » (20261206) reste disponible en secours. La page /p/ ne change pas.

-- 1. Registre des landings (accès uniquement par les fonctions owner et serveur)
CREATE TABLE IF NOT EXISTS public.landing_sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host text NOT NULL UNIQUE CHECK (host ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  label text CHECK (label IS NULL OR char_length(label) <= 80),
  secret_hash text NOT NULL CHECK (secret_hash ~ '^[0-9a-f]{64}$'),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.landing_sites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.landing_sites FROM anon, authenticated;

-- 2. Liens « landing » : domaine et p calculés depuis l'adresse ; validation owner
ALTER TABLE public.user_links ADD COLUMN IF NOT EXISTS lead_host text
  GENERATED ALWAYS AS (lower(substring(url from '^https?://([^/:?#]+)'))) STORED;
ALTER TABLE public.user_links ADD COLUMN IF NOT EXISTS lead_p text
  GENERATED ALWAYS AS (lower(substring(url from '[?&]p=([^&#]+)'))) STORED;
ALTER TABLE public.user_links ADD COLUMN IF NOT EXISTS lead_approved boolean NOT NULL DEFAULT false;
ALTER TABLE public.user_links ADD COLUMN IF NOT EXISTS lead_review_requested_at timestamptz;
ALTER TABLE public.user_links ADD COLUMN IF NOT EXISTS lead_review_email text;

-- Premier arrivé, seul servi : un couple (domaine, p) ne reçoit des prospects que pour un seul compte.
CREATE UNIQUE INDEX IF NOT EXISTS user_links_landing_claim_uidx ON public.user_links (lead_host, lead_p)
  WHERE kind = 'landing' AND accepts_leads AND lead_p IS NOT NULL;

-- Le conseiller voit si sa landing est reconnue (sans rien savoir des autres landings).
CREATE OR REPLACE FUNCTION public.landing_site_registered(p_host text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.landing_sites WHERE host = lower(trim(p_host)) AND active)
$$;
REVOKE ALL ON FUNCTION public.landing_site_registered(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.landing_site_registered(text) TO authenticated;

-- 3. Création du contact à partir d'une demande (interne : appelée par les fonctions ci-dessous)
CREATE OR REPLACE FUNCTION public.landing_lead_create_contact(p_submission uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub public.lead_submissions%ROWTYPE;
  v_link public.user_links%ROWTYPE;
  v_client uuid;
  v_brand_name text;
  v_locale text;
BEGIN
  SELECT * INTO v_sub FROM public.lead_submissions WHERE id = p_submission;
  IF v_sub.id IS NULL OR v_sub.client_id IS NOT NULL THEN RETURN v_sub.client_id; END IF;
  SELECT * INTO v_link FROM public.user_links WHERE id = v_sub.link_id;
  SELECT name INTO v_brand_name FROM public.brands WHERE id = v_link.brand_id;
  SELECT coalesce(locale, 'fr') INTO v_locale FROM public.profiles WHERE id = v_sub.user_id;

  -- Seule la limite du plan Gratuit est tolérée : la demande reste « en attente ».
  BEGIN
    INSERT INTO public.clients (user_id, full_name, first_name, email, phone, source, contact_role, pipeline_stage,
                                inscription_date, tracking_consent_at, lead_provenance, lead_intent)
    VALUES (
      v_sub.user_id, v_sub.full_name,
      CASE WHEN position(' ' IN v_sub.full_name) > 0 THEN split_part(v_sub.full_name, ' ', 1) ELSE NULL END,
      v_sub.email, v_sub.phone, 'Landing page', ARRAY['prospect'], 'new_lead', current_date, v_sub.created_at,
      v_sub.provenance, v_sub.intent
    )
    RETURNING id INTO v_client;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'CONTACT_QUOTA_REACHED' THEN RETURN NULL; END IF;
    RAISE;
  END;

  IF v_link.brand_id IS NOT NULL THEN
    INSERT INTO public.client_brands (user_id, client_id, brand_id, source, source_at)
    VALUES (v_sub.user_id, v_client, v_link.brand_id, 'lead_page', now())
    ON CONFLICT DO NOTHING;
  END IF;
  IF v_sub.message IS NOT NULL THEN
    INSERT INTO public.notes (client_id, user_id, content) VALUES (v_client, v_sub.user_id, v_sub.message);
  END IF;
  INSERT INTO public.followups (client_id, user_id, title, due_date, done)
  VALUES (
    v_client, v_sub.user_id,
    CASE WHEN v_locale LIKE 'fr%'
      THEN 'Nouveau prospect ' || coalesce(v_brand_name, '') || ' via ta landing : ' || v_sub.full_name || coalesce(' (' || v_sub.intent || ')', '')
      ELSE 'New ' || coalesce(v_brand_name, '') || ' prospect from your landing page: ' || v_sub.full_name || coalesce(' (' || v_sub.intent || ')', '')
    END,
    current_date, false
  );
  UPDATE public.lead_submissions SET client_id = v_client, status = 'created' WHERE id = v_sub.id;
  RETURN v_client;
END;
$$;
REVOKE ALL ON FUNCTION public.landing_lead_create_contact(uuid) FROM PUBLIC, anon, authenticated;

-- 4. Porte d'entrée « landing connectée » (réservée au serveur)
CREATE OR REPLACE FUNCTION public.submit_site_lead(
  p_site_secret text, p_p text, p_advisor_email text, p_visitor_hash text,
  p_full_name text, p_email text, p_phone text, p_message text, p_consent boolean,
  p_provenance text, p_intent text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_site public.landing_sites%ROWTYPE;
  v_link public.user_links%ROWTYPE;
  v_name text := left(trim(coalesce(p_full_name, '')), 120);
  v_email text := nullif(lower(left(trim(coalesce(p_email, '')), 200)), '');
  v_phone text := nullif(left(trim(coalesce(p_phone, '')), 40), '');
  v_message text := nullif(left(trim(coalesce(p_message, '')), 2000), '');
  v_provenance text := CASE WHEN p_provenance ~ '^[a-z0-9-]{1,40}$' THEN p_provenance END;
  v_intent text := CASE WHEN p_intent ~ '^[a-z0-9-]{1,40}$' THEN p_intent END;
  v_claimed text := nullif(lower(trim(coalesce(p_advisor_email, ''))), '');
  v_account text;
  v_existing public.lead_submissions%ROWTYPE;
  v_submission uuid;
BEGIN
  SELECT * INTO v_site FROM public.landing_sites
   WHERE secret_hash = encode(sha256(convert_to(coalesce(p_site_secret, ''), 'UTF8')), 'hex') AND active;
  IF v_site.id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_SITE_UNKNOWN';
  END IF;

  SELECT * INTO v_link FROM public.user_links
   WHERE kind = 'landing' AND accepts_leads AND brand_id IS NOT NULL
     AND lead_host = v_site.host AND lead_p = lower(trim(coalesce(p_p, '')));
  IF v_link.id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_NOT_FOUND';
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

  IF (SELECT count(*) FROM public.lead_submissions WHERE link_id = v_link.id AND created_at > now() - interval '1 hour') >= 30
     OR (p_visitor_hash IS NOT NULL AND (SELECT count(*) FROM public.lead_submissions WHERE visitor_hash = p_visitor_hash AND created_at > now() - interval '1 hour') >= 5) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_RATE_LIMIT';
  END IF;

  -- Doublon du jour : mise à jour de la demande, pas de second contact.
  SELECT * INTO v_existing FROM public.lead_submissions
   WHERE link_id = v_link.id AND created_at > now() - interval '1 day'
     AND ((v_email IS NOT NULL AND email = v_email) OR (v_phone IS NOT NULL AND phone = v_phone))
   ORDER BY created_at DESC LIMIT 1;
  IF v_existing.id IS NOT NULL THEN
    UPDATE public.lead_submissions SET intent = coalesce(v_intent, intent), message = coalesce(v_message, message) WHERE id = v_existing.id;
    IF v_existing.client_id IS NOT NULL THEN
      UPDATE public.clients SET lead_intent = coalesce(v_intent, lead_intent) WHERE id = v_existing.client_id;
      IF v_message IS NOT NULL THEN
        INSERT INTO public.notes (client_id, user_id, content) VALUES (v_existing.client_id, v_link.user_id, v_message);
      END IF;
    END IF;
    UPDATE public.user_links SET last_lead_at = now() WHERE id = v_link.id;
    RETURN CASE WHEN v_existing.client_id IS NULL THEN 'pending' ELSE 'ok' END;
  END IF;

  INSERT INTO public.lead_submissions (link_id, user_id, full_name, email, phone, message, consent, provenance, intent, visitor_hash)
  VALUES (v_link.id, v_link.user_id, v_name, v_email, v_phone, v_message, true, v_provenance, v_intent, p_visitor_hash)
  RETURNING id INTO v_submission;
  UPDATE public.user_links SET last_lead_at = now() WHERE id = v_link.id;

  -- Anti-usurpation : l'e-mail transmis par la landing doit être celui du compte (ou lien validé par l'owner).
  SELECT lower(email) INTO v_account FROM auth.users WHERE id = v_link.user_id;
  IF v_link.lead_approved OR (v_claimed IS NOT NULL AND v_claimed = v_account) THEN
    RETURN CASE WHEN public.landing_lead_create_contact(v_submission) IS NULL THEN 'pending' ELSE 'ok' END;
  END IF;

  UPDATE public.user_links
     SET lead_review_requested_at = coalesce(lead_review_requested_at, now()), lead_review_email = v_claimed
   WHERE id = v_link.id;
  RETURN 'pending';
END;
$$;
REVOKE ALL ON FUNCTION public.submit_site_lead(text, text, text, text, text, text, text, text, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_site_lead(text, text, text, text, text, text, text, text, boolean, text, text) TO service_role;

-- Le mode « code de liaison » utilise désormais la même création de contact.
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
  v_origin_host text;
  v_existing public.lead_submissions%ROWTYPE;
  v_submission uuid;
BEGIN
  SELECT * INTO v_link FROM public.user_links
   WHERE lead_code = p_code AND kind = 'landing' AND accepts_leads AND brand_id IS NOT NULL;
  IF v_link.id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_NOT_FOUND';
  END IF;
  v_origin_host := lower(substring(coalesce(p_origin, '') from '^https://([^/:?#]+)'));
  IF v_origin_host IS NULL OR v_origin_host <> v_link.lead_host THEN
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
  IF (SELECT count(*) FROM public.lead_submissions WHERE link_id = v_link.id AND created_at > now() - interval '1 hour') >= 30
     OR (p_visitor_hash IS NOT NULL AND (SELECT count(*) FROM public.lead_submissions WHERE visitor_hash = p_visitor_hash AND created_at > now() - interval '1 hour') >= 5) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'LEAD_RATE_LIMIT';
  END IF;

  SELECT * INTO v_existing FROM public.lead_submissions
   WHERE link_id = v_link.id AND created_at > now() - interval '1 day'
     AND ((v_email IS NOT NULL AND email = v_email) OR (v_phone IS NOT NULL AND phone = v_phone))
   ORDER BY created_at DESC LIMIT 1;
  IF v_existing.id IS NOT NULL THEN
    UPDATE public.lead_submissions SET intent = coalesce(v_intent, intent), message = coalesce(v_message, message) WHERE id = v_existing.id;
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
  PERFORM public.landing_lead_create_contact(v_submission);
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.submit_landing_lead(text, text, text, text, text, text, text, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_landing_lead(text, text, text, text, text, text, text, boolean, text, text) TO service_role;

-- 5. Console owner : landings et validations (rôle owner + double authentification)
CREATE OR REPLACE FUNCTION public.owner_list_landing_sites()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_owner() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OWNER_ROLE_REQUIRED';
  END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(r ORDER BY r.created_at DESC), '[]'::jsonb) FROM (
      SELECT s.id, s.host, s.label, s.active, s.created_at,
        (SELECT count(*) FROM public.user_links l WHERE l.kind = 'landing' AND l.accepts_leads AND l.lead_host = s.host) AS connected,
        (SELECT max(l.last_lead_at) FROM public.user_links l WHERE l.kind = 'landing' AND l.lead_host = s.host) AS last_lead_at
      FROM public.landing_sites s
    ) r
  );
END;
$$;

-- Crée une landing (ou régénère sa clé) : la clé n'est renvoyée qu'une fois, seule son empreinte est stockée.
CREATE OR REPLACE FUNCTION public.owner_save_landing_site(p_host text, p_label text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_host text := lower(trim(coalesce(p_host, '')));
  v_secret text := 'olk_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_owner() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OWNER_ROLE_REQUIRED';
  END IF;
  v_host := regexp_replace(regexp_replace(v_host, '^https?://', ''), '[/:?#].*$', '');
  INSERT INTO public.landing_sites (host, label, secret_hash, created_by)
  VALUES (v_host, nullif(trim(coalesce(p_label, '')), ''), encode(sha256(convert_to(v_secret, 'UTF8')), 'hex'), auth.uid())
  ON CONFLICT (host) DO UPDATE
    SET secret_hash = excluded.secret_hash, label = coalesce(excluded.label, public.landing_sites.label), active = true, updated_at = now();
  RETURN v_secret;
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_set_landing_site_active(p_site_id uuid, p_active boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_owner() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OWNER_ROLE_REQUIRED';
  END IF;
  UPDATE public.landing_sites SET active = p_active, updated_at = now() WHERE id = p_site_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_list_landing_reviews()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_owner() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OWNER_ROLE_REQUIRED';
  END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(r ORDER BY r.requested_at), '[]'::jsonb) FROM (
      SELECT l.id AS link_id, l.lead_host AS host, l.lead_p AS p, l.lead_review_email AS claimed_email,
             u.email::text AS account_email, p.full_name, l.lead_review_requested_at AS requested_at,
             (SELECT count(*) FROM public.lead_submissions s WHERE s.link_id = l.id AND s.status = 'pending') AS pending
      FROM public.user_links l
      JOIN auth.users u ON u.id = l.user_id
      LEFT JOIN public.profiles p ON p.id = l.user_id
      WHERE l.lead_review_requested_at IS NOT NULL AND NOT l.lead_approved AND l.accepts_leads
    ) r
  );
END;
$$;

-- Valider : le lien reçoit désormais les prospects, et les demandes en attente deviennent des contacts.
-- Refuser : la réception est coupée sur ce lien (les demandes restent conservées en attente).
CREATE OR REPLACE FUNCTION public.owner_review_landing_link(p_link_id uuid, p_approve boolean)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sub uuid;
  v_created integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_owner() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OWNER_ROLE_REQUIRED';
  END IF;
  IF p_approve THEN
    UPDATE public.user_links SET lead_approved = true, lead_review_requested_at = NULL WHERE id = p_link_id;
    FOR v_sub IN SELECT id FROM public.lead_submissions WHERE link_id = p_link_id AND status = 'pending' AND client_id IS NULL ORDER BY created_at LOOP
      IF public.landing_lead_create_contact(v_sub) IS NOT NULL THEN v_created := v_created + 1; END IF;
    END LOOP;
  ELSE
    UPDATE public.user_links SET accepts_leads = false, lead_review_requested_at = NULL WHERE id = p_link_id;
  END IF;
  RETURN v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.owner_list_landing_sites() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.owner_save_landing_site(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.owner_set_landing_site_active(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.owner_list_landing_reviews() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.owner_review_landing_link(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_list_landing_sites() TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_save_landing_site(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_set_landing_site_active(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_list_landing_reviews() TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_review_landing_link(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
