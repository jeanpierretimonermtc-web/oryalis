import { supabase } from '@/shared/lib/supabase'
import type { UserLink, UserLinkKind } from '@/shared/lib/types'

export const SOCIAL_KINDS: UserLinkKind[] = ['instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'whatsapp']
export const GENERAL_KINDS: UserLinkKind[] = ['website', 'booking']
export const BRAND_KINDS: UserLinkKind[] = ['order', 'landing']

export type LinkDraft = { id?: string; brand_id: string | null; kind: UserLinkKind; url: string; label: string | null }

// Table absente tant que la migration 20261204_user_links n'est pas exécutée : l'écran l'indique
// au lieu de planter.
export class LinksUnavailableError extends Error {
  constructor() { super('links_unavailable') }
}

function isMissingTable(error: { code?: string; message?: string }): boolean {
  return error.code === '42P01' || error.code === 'PGRST205' || /user_links/.test(error.message ?? '') && /not find|does not exist/i.test(error.message ?? '')
}

export async function fetchMyLinks(): Promise<UserLink[]> {
  const { data, error } = await supabase
    .from('user_links')
    .select('*')
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) {
    if (isMissingTable(error)) throw new LinksUnavailableError()
    throw error
  }
  return (data ?? []) as UserLink[]
}

// Accepte « monsite.fr » ou « instagram.com/moi » : https:// est ajouté. null si l'adresse est invalide.
export function normalizeLinkUrl(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`
  if (/\s/.test(withScheme) || withScheme.length > 500) return null
  try {
    const url = new URL(withScheme)
    if (!url.hostname.includes('.')) return null
    return withScheme
  } catch {
    return null
  }
}

// Enregistre l'état voulu : met à jour, crée, et supprime les liens vidés. Chaque brouillon a déjà
// une URL normalisée (ou vide pour une suppression).
export async function saveMyLinks(existing: UserLink[], drafts: LinkDraft[]): Promise<void> {
  const keptIds = new Set<string>()
  let position = 0
  for (const d of drafts) {
    const url = d.url.trim()
    const label = d.label?.trim() || null
    if (!url) continue
    position += 1
    if (d.id) {
      keptIds.add(d.id)
      const before = existing.find(l => l.id === d.id)
      if (before && before.url === url && before.label === label && before.position === position) continue
      const { error } = await supabase.from('user_links').update({ url, label, position, updated_at: new Date().toISOString() }).eq('id', d.id)
      if (error) throw error
    } else {
      const { error } = await supabase.from('user_links').insert({ brand_id: d.brand_id, kind: d.kind, url, label, position })
      if (error) throw error
    }
  }
  const toDelete = existing.filter(l => !keptIds.has(l.id)).map(l => l.id)
  if (toDelete.length > 0) {
    const { error } = await supabase.from('user_links').delete().in('id', toDelete)
    if (error) throw error
  }
}

// LANDING-LEADS-1 — réception des prospects d'une landing (schéma B). Le code de liaison est créé
// par la base (rotate_landing_lead_code) ; activer sans code en crée un.
// Un autre compte reçoit déjà les prospects de cette landing pour ce « p » (premier arrivé, seul servi).
export class LandingClaimTakenError extends Error {
  constructor() { super('landing_claim_taken') }
}

export async function setLandingLeads(link: UserLink, enabled: boolean): Promise<void> {
  if (enabled && !link.lead_code) await rotateLandingLeadCode(link.id)
  const { error } = await supabase.from('user_links').update({ accepts_leads: enabled, updated_at: new Date().toISOString() }).eq('id', link.id)
  if (error?.code === '23505') throw new LandingClaimTakenError()
  if (error) throw error
}

// Landing déclarée par l'owner : connexion automatique (pas de code à transmettre).
export async function isLandingRegistered(host: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('landing_site_registered', { p_host: host })
  if (error) return false
  return data === true
}

export async function rotateLandingLeadCode(linkId: string): Promise<string> {
  const { data, error } = await supabase.rpc('rotate_landing_lead_code', { p_link_id: linkId })
  if (error) throw error
  return data as string
}

// Texte prêt à envoyer : un lien par ligne, avec son nom.
export function formatLinksForMessage(links: UserLink[], kindLabel: (kind: UserLinkKind) => string, brandName: (brandId: string) => string | null): string {
  return links
    .map(l => {
      const name = l.label || kindLabel(l.kind)
      const brand = l.brand_id ? brandName(l.brand_id) : null
      return `${brand ? `${name} ${brand}` : name} : ${l.url}`
    })
    .join('\n')
}
