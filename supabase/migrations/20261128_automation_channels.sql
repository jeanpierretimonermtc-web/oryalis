-- Relances automatiques : canal et message choisis par l'utilisateur pour chaque règle, à côté
-- des délais déjà personnalisables (automation_delays).
-- automation_channels : { "<id de règle>": "whatsapp" | "sms" | "email" | "call" }
-- automation_messages : { "<id de règle>": "<message, variables {prénom} {mon_prénom}>" }
-- Règle absente = canal / message par défaut de la règle.

ALTER TABLE public.user_business_profiles
  ADD COLUMN IF NOT EXISTS automation_channels jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS automation_messages jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.user_business_profiles
  DROP CONSTRAINT IF EXISTS user_business_profiles_automation_channels_check,
  ADD CONSTRAINT user_business_profiles_automation_channels_check
    CHECK (
      jsonb_typeof(automation_channels) = 'object'
      AND NOT jsonb_path_exists(automation_channels, '$.* ? (@ != "whatsapp" && @ != "sms" && @ != "email" && @ != "call")')
    );

ALTER TABLE public.user_business_profiles
  DROP CONSTRAINT IF EXISTS user_business_profiles_automation_messages_check,
  ADD CONSTRAINT user_business_profiles_automation_messages_check
    CHECK (
      jsonb_typeof(automation_messages) = 'object'
      AND NOT jsonb_path_exists(automation_messages, '$.* ? (@.type() != "string")')
      AND octet_length(automation_messages::text) <= 20000
    );
