import type { TFunction } from 'i18next'

// LANDING-LEADS-1 — « landing-omega3 · souhaite commander ». Les intentions connues sont traduites,
// les autres affichées telles quelles (lettres minuscules, chiffres, tirets).
export function leadOriginText(provenance: string | null | undefined, intent: string | null | undefined, t: TFunction): string | null {
  const parts: string[] = []
  if (provenance) parts.push(provenance)
  if (intent) parts.push(t(`landing_leads.intents.${intent}`, { defaultValue: intent }))
  return parts.length > 0 ? parts.join(' · ') : null
}
