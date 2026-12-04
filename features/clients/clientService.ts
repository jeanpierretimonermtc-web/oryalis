import { supabase } from '@/shared/lib/supabase'
import type { Client, ClientListItem, ArchivedClientListItem, ContactRole, ProspectTemperature, LrpFrequencyUnit } from '@/shared/lib/types'
import { deriveLastName } from '@/shared/lib/clientName'

// LRP-4 — isLrpProgramActive(status, nextDate) (LRP-2) est retirée : sa condition
// status==='active'+nextDate!=null est désormais évaluée directement sur recurring_programs
// (filtrée status='active' côté requête pour alertService/useDashboard/networkService, ou
// vérifiée inline là où le programme est déjà chargé) — plus de logique séparée à maintenir sur
// l'ancien modèle clients.lrp_status/next_lrp_date, gelé.

// Nombre de jours (peut être négatif) avant l'échéance LRP — seule implémentation officielle,
// remplace les calculs dupliqués dans alertService/useDashboard/network.
export function getDaysUntilLrp(nextDate: string): number {
  return Math.ceil((new Date(nextDate).getTime() - Date.now()) / 86400000)
}

// LRP-3 §5 — SEULE implémentation officielle du calcul de prochaine échéance à partir d'une
// date de référence + une fréquence. Logique calendaire correcte pour 'month' : un mois cible
// inexistant (ex. 31 janvier + 1 mois → 31 février) est ramené au dernier jour réel de ce mois
// (28/29 février), jamais un débordement silencieux sur mars. Retourne toujours 'YYYY-MM-DD'.
export function calculateNextLrpDate(baseDate: string, frequencyValue: number, frequencyUnit: LrpFrequencyUnit): string {
  const base = new Date(baseDate + 'T00:00:00')
  let result: Date
  if (frequencyUnit === 'week') {
    result = new Date(base)
    result.setDate(result.getDate() + frequencyValue * 7)
  } else {
    const targetYear = base.getFullYear()
    const targetMonthIndex = base.getMonth() + frequencyValue
    const lastDayOfTargetMonth = new Date(targetYear, targetMonthIndex + 1, 0).getDate()
    result = new Date(targetYear, targetMonthIndex, Math.min(base.getDate(), lastDayOfTargetMonth))
  }
  const y = result.getFullYear()
  const m = String(result.getMonth() + 1).padStart(2, '0')
  const d = String(result.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// Tri par nom de famille plutôt que par full_name brut (= prénom en premier) — les
// praticiens pensent "NOM Prénom" (convention observée dans leurs propres classeurs de
// suivi), pas dans l'ordre où Oryalis construit full_name en interne.
function sortByLastName<T extends { full_name: string; first_name: string | null }>(clients: T[]): T[] {
  return [...clients].sort((a, b) => {
    const la = deriveLastName(a.full_name, a.first_name)
    const lb = deriveLastName(b.full_name, b.first_name)
    return la.localeCompare(lb, 'fr') || a.full_name.localeCompare(b.full_name, 'fr')
  })
}

export interface ProspectScoreInput {
  client: Pick<Client, 'contact_role' | 'last_interaction_at'>
  lastRdvDate?: string | null
  totalRdv?: number
  followupTemperature?: ProspectTemperature | null
  pipelineStage?: string | null
}

export function computeProspectScore({
  client, lastRdvDate, totalRdv = 0, followupTemperature, pipelineStage,
}: ProspectScoreInput): number {
  let score = 0

  // Temperature signal (from most recent followup)
  if (followupTemperature === 'very_hot') score += 35
  else if (followupTemperature === 'hot') score += 20

  // Pipeline stage signal
  if (pipelineStage === 'follow_up' || pipelineStage === 'proposal_sent') score += 20

  // Recent appointment bonus
  if (lastRdvDate) {
    const days = Math.floor((Date.now() - new Date(lastRdvDate).getTime()) / 86400000)
    if (days < 7) score += 15
  }

  // Engagement depth bonus
  if (totalRdv > 2) score += 10

  // Network role bonus
  if (client.contact_role.includes('distributor') || client.contact_role.includes('leader')) score += 10

  // Inactivity penalty
  if (client.last_interaction_at) {
    const days = Math.floor((Date.now() - new Date(client.last_interaction_at).getTime()) / 86400000)
    if (days > 30) score -= 20
  }

  return Math.max(0, Math.min(100, score))
}

export type ClientInput = Omit<Client,
  'id' | 'user_id' | 'created_at' | 'updated_at' | 'archived_at' | 'pipeline_stage_updated_at' |
  'next_action_at' | 'next_action_source' | 'next_action_source_id' | 'last_interaction_at' | 'status' |
  ClientExpectationField
>

// CONTACT-EXPECTATIONS-1 — "Ses attentes" : écrites uniquement via updateClientExpectations.
export const CLIENT_EXPECTATION_FIELDS = [
  'expectation_goals', 'expectation_habits', 'expectation_motivation', 'contact_preference', 'next_exchange_questions',
] as const
export type ClientExpectationField = typeof CLIENT_EXPECTATION_FIELDS[number]
export type ClientExpectations = Pick<Client, ClientExpectationField>

export async function updateClientExpectations(id: string, input: ClientExpectations) {
  const { data, error } = await supabase
    .from('clients')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data as Client
}

export type ClientSensitiveInput = Pick<Client, 'medical_treatment' | 'medical_notes' | 'particularities'>

export async function updateClientSensitive(id: string, input: ClientSensitiveInput) {
  return updateClient(id, input)
}

const CLIENT_LIST_COLUMNS = 'id, full_name, first_name, avatar_url, email, phone, status, pipeline_stage, contact_role, sponsor_id, last_interaction_at, next_action_at, next_action_type, next_action_source, is_vip, manually_inactive, created_at'

export async function getClients(userId: string) {
  const query = (columns: string) => supabase.from('clients').select(columns).eq('user_id', userId).is('archived_at', null)
  let { data, error } = await query(`${CLIENT_LIST_COLUMNS}, lead_provenance, lead_intent`)
  // Colonnes de provenance absentes tant que la migration 20261206_landing_leads n'est pas exécutée.
  if (error?.code === '42703') ({ data, error } = await query(CLIENT_LIST_COLUMNS))
  if (error) throw error
  return sortByLastName(data as unknown as ClientListItem[])
}

export async function getArchivedClients(userId: string) {
  const { data, error } = await supabase
    .from('clients')
    .select('id, full_name, archived_at')
    .eq('user_id', userId)
    .not('archived_at', 'is', null)
    .order('archived_at', { ascending: false })
  if (error) throw error
  return data as ArchivedClientListItem[]
}

export async function getClient(id: string) {
  const { data, error } = await supabase
    .from('clients')
    .select('*')
    .eq('id', id)
    .single()
  if (error) throw error
  return data as Client
}

export async function createClient(userId: string, input: ClientInput) {
  const { data, error } = await supabase
    .from('clients')
    .insert({ ...input, user_id: userId })
    .select()
    .single()
  if (error) throw error
  return data as Client
}

export async function updateClient(id: string, input: Partial<ClientInput>) {
  const { data, error } = await supabase
    .from('clients')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data as Client
}

export async function deleteClient(id: string) {
  const { error } = await supabase.from('clients').delete().eq('id', id)
  if (error) throw error
}

// Contact minimal (nom + coordonnées), tout le reste à sa valeur par défaut : utilisé par
// l'import de commandes (clients) et la page prospect (prospects).
export function buildMinimalClientInput(name: string, email: string | null, phone: string | null, role: 'customer' | 'prospect'): ClientInput {
  const parts = name.trim().split(/\s+/)
  return {
    first_name: parts.length > 1 ? parts[0] : null,
    full_name: name.trim(),
    avatar_url: null, email, phone,
    is_vip: false, manually_inactive: false,
    inscription_date: new Date().toISOString().split('T')[0],
    birth_date: null, profession: null, children: null, source: null, country: null, timezone: null,
    client_type: null, interests: [], particularities: null, medical_treatment: false, medical_notes: null,
    doterra_id: null, loyalty_notes: null, address: null, language: 'fr',
    next_lrp_date: null, lrp_status: 'not_enrolled', lrp_loyalty_percent: null, lrp_start_date: null,
    lrp_frequency_value: null, lrp_frequency_unit: null, tracking_consent_at: null, welcome_email_sent: false,
    first_contact_date: null, first_purchase_date: null, acquisition_source: null,
    next_action_date: null, next_action_type: null, referrals_count: 0, referral_count: 0, network_potential: null,
    contact_role: [role], pipeline_stage: role === 'customer' ? 'customer' : 'new_lead', sponsor_id: null,
  }
}

// WORLD-CLOCK-1 — contacts actifs ayant un fuseau horaire renseigné (horloge de l'accueil).
export type ContactTimeZone = Pick<Client, 'id' | 'first_name' | 'full_name' | 'timezone'>

export async function fetchContactTimeZones(userId: string): Promise<ContactTimeZone[]> {
  const { data, error } = await supabase
    .from('clients')
    .select('id, first_name, full_name, timezone')
    .eq('user_id', userId)
    .is('archived_at', null)
    .not('timezone', 'is', null)
  if (error) throw error
  return (data ?? []) as ContactTimeZone[]
}

export async function searchClients(userId: string, query: string, role?: ContactRole) {
  let q = supabase
    .from('clients')
    .select('id, full_name, first_name, avatar_url, email, phone, status, pipeline_stage, contact_role, sponsor_id, last_interaction_at, next_action_at, next_action_type, next_action_source, is_vip, manually_inactive, created_at')
    .eq('user_id', userId)
    .is('archived_at', null)
    .ilike('full_name', `%${query}%`)
    // Recherche interactive : un ensemble utile pour l'UI, pas toute la table — distinct de
    // la future pagination de la liste Contacts (P2.2.1, hors périmètre de ce champ).
    .limit(30)
  if (role) q = q.contains('contact_role', [role])
  const { data, error } = await q
  if (error) throw error
  return sortByLastName(data as ClientListItem[])
}

// Sous-ensemble léger utilisé par les pickers de contact (ex. sélection de contact sur un
// RDV) — pas besoin des champs complets de Client pour un simple choix dans une liste.
export type ClientPickerItem = Pick<Client, 'id' | 'full_name' | 'first_name' | 'email' | 'contact_role' | 'pipeline_stage'> &
  Partial<Pick<Client, 'phone' | 'address' | 'timezone'>>

export async function searchClientsForPicker(userId: string, query?: string): Promise<ClientPickerItem[]> {
  let q = supabase
    .from('clients')
    .select('id, full_name, first_name, email, phone, address, timezone, contact_role, pipeline_stage')
    .eq('user_id', userId)
    .is('archived_at', null)
    .order('full_name')
  q = query && query.length >= 2 ? q.ilike('full_name', `%${query}%`).limit(20) : q.limit(60)
  const { data, error } = await q
  if (error) throw error
  return data as ClientPickerItem[]
}

export async function archiveClient(id: string) {
  const { error } = await supabase
    .from('clients')
    .update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw error
}

export async function restoreClient(id: string) {
  const { error } = await supabase
    .from('clients')
    .update({ archived_at: null, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw error
}
