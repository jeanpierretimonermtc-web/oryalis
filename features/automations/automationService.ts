import { supabase } from '@/shared/lib/supabase'
import type { NextActionType } from '@/shared/lib/types'
import { hasActiveCareJourney, CARE_JOURNEY_SUPERSEDED_RULES } from '@/features/care/careJourneyService'
import { fetchActiveProgramForClient } from '@/features/clients/recurringProgramService'

// ── Types ─────────────────────────────────────────────────────────────────────

export type AutoTrigger = 'first_order' | 'order' | 'appointment' | 'no_contact'

export interface AutomationRule {
  id:          string
  trigger:     AutoTrigger
  moduleKey:   string
  delayDays:   number
  showDelayPrefix?: boolean     // false → pas de préfixe "J+X ·" dans le titre (ex: seuil d'inactivité)
  title:       string          // variables: {prénom}, {délai}
  actionType:  NextActionType
  description: string          // variables: {délai}
  // Message proposé à l'envoi (variables : {prénom}, {mon_prénom}) ; personnalisable par règle.
  message:     string
}

// ── Règles par défaut ─────────────────────────────────────────────────────────
// Le délai (J+X) affiché devant le titre est calculé dynamiquement à partir du
// délai effectif (par défaut ou reconfiguré par l'utilisateur) — ne jamais
// l'écrire en dur dans `title`/`description`, sous peine de désynchronisation.

export const AUTOMATION_RULES: AutomationRule[] = [
  // ── Première commande (J+3, J+30) ─────────────────────────────────────────
  // ids/délais conservés depuis l'ancien déclencheur "Nouveau client" pour ne
  // pas perdre les délais déjà personnalisés par l'utilisateur (automation_delays
  // est keyé par id de règle) — seuls trigger/moduleKey changent.
  {
    id: 'nc_j3',  trigger: 'first_order', moduleKey: 'auto_first_order', delayDays: 3,
    title:       'Réception produits {prénom}',
    actionType:  'whatsapp',
    description: 'Vérifier que le client a bien reçu ses produits',
    message:     'Coucou {prénom} 😊 Tes produits sont bien arrivés ? Si tu as la moindre question pour bien démarrer, je suis là !',
  },
  {
    id: 'nc_j30', trigger: 'first_order', moduleKey: 'auto_first_order', delayDays: 30,
    title:       'Bilan {prénom} — satisfaction ?',
    actionType:  'call',
    description: 'Bilan pour fidéliser le nouveau client',
    message:     'Bonjour {prénom}, ça fait un mois que tu as commencé 🌿 Comment tu te sens ? Je t’appelle volontiers pour faire le point ensemble.',
  },

  // ── Commande (J+3, J+15, J+30) ────────────────────────────────────────────
  {
    id: 'ord_j3',  trigger: 'order', moduleKey: 'auto_order', delayDays: 3,
    title:       'Réception commande {prénom} — bien reçu ?',
    actionType:  'whatsapp',
    description: 'Confirmer la bonne réception de la commande',
    message:     'Coucou {prénom} 😊 Ta commande est bien arrivée ? Tout est en ordre ?',
  },
  {
    id: 'ord_j15', trigger: 'order', moduleKey: 'auto_order', delayDays: 15,
    title:       'Retours produits {prénom}',
    actionType:  'whatsapp',
    description: 'Recueillir les retours après utilisation',
    message:     'Bonjour {prénom} 🌿 Alors, tes premières impressions sur les produits ? Ça me ferait plaisir d’avoir ton retour !',
  },
  // RUNOUT-1 — « presque fini » : quelques jours avant la fin estimée du produit (délai
  // réglable dans Automatisations) ; ignorée si le client a déjà un abonnement actif.
  {
    id: 'ord_runout', trigger: 'order', moduleKey: 'auto_order', delayDays: 25,
    title:       'Bientôt à court {prénom} — on prévoit la suite ?',
    actionType:  'whatsapp',
    description: 'Le produit arrive bientôt à sa fin : proposer de recommander avant la rupture',
    message:     'Coucou {prénom} ! Tu dois bientôt arriver au bout de tes produits 😊 On prévoit la suite ensemble pour ne pas être à court ?',
  },
  {
    id: 'ord_j30', trigger: 'order', moduleKey: 'auto_order', delayDays: 30,
    title:       'Check {prénom} — nouvelle commande ?',
    actionType:  'call',
    description: 'Fidélisation et opportunité de récommande',
    message:     'Bonjour {prénom}, un mois déjà ! Comment ça se passe avec tes produits ? On peut faire un petit point pour ta prochaine commande 🌿',
  },

  // ── Rendez-vous complété (J+7) ────────────────────────────────────────────
  {
    id: 'appt_j7', trigger: 'appointment', moduleKey: 'auto_appointment', delayDays: 7,
    title:       'Feedback RDV {prénom} — des questions ?',
    actionType:  'whatsapp',
    description: 'Suivi après le rendez-vous',
    message:     'Bonjour {prénom} 😊 Merci encore pour notre rendez-vous ! As-tu des questions depuis ? Je reste disponible.',
  },

  // ── Sans contact > 30 jours ───────────────────────────────────────────────
  {
    id: 'noc_30d', trigger: 'no_contact', moduleKey: 'auto_no_contact', delayDays: 30,
    showDelayPrefix: false,
    title:       'Reprendre contact {prénom} — absent depuis {délai}+ jours',
    actionType:  'call',
    description: 'Relance automatique après {délai} jours sans contact',
    message:     'Coucou {prénom} 🌿 Ça fait un moment ! Comment vas-tu ? J’avais envie de prendre de tes nouvelles 😊',
  },
]

export const TRIGGER_LABELS: Record<AutoTrigger, string> = {
  first_order: 'Première commande',
  order:       'Nouvelle commande',
  appointment: 'RDV complété',
  no_contact:  'Sans contact 30+ jours',
}

export const TRIGGER_ICONS: Record<AutoTrigger, string> = {
  first_order: '🎉',
  order:       '🛒',
  appointment: '📅',
  no_contact:  '😴',
}

export const TRIGGER_MODULE: Record<AutoTrigger, string> = {
  first_order: 'auto_first_order',
  order:       'auto_order',
  appointment: 'auto_appointment',
  no_contact:  'auto_no_contact',
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function dueDateStr(daysFromNow: number): string {
  const d = new Date()
  d.setDate(d.getDate() + daysFromNow)
  return d.toISOString().split('T')[0]
}

function renderText(text: string, prénom: string, delayDays: number): string {
  return text.replace(/\{prénom\}/g, prénom).replace(/\{délai\}/g, String(delayDays))
}

export function renderRuleTitle(rule: AutomationRule, prénom: string, delayDays: number): string {
  const body = renderText(rule.title, prénom, delayDays)
  return rule.showDelayPrefix === false ? body : `J+${delayDays} · ${body}`
}

export function renderRuleDescription(rule: AutomationRule, delayDays: number): string {
  return renderText(rule.description, '', delayDays)
}

interface AutomationConfig {
  modules: string[]
  delays: Record<string, number>
  channels: Record<string, NextActionType>
  messages: Record<string, string>
}

async function getAutomationConfig(userId: string): Promise<AutomationConfig> {
  const { data: profile } = await supabase.from('profiles').select('plan').eq('id', userId).single()
  if (!['pro', 'cabinet', 'advisor', 'leader', 'enterprise'].includes(profile?.plan ?? 'free')) {
    return { modules: [], delays: {}, channels: {}, messages: {} }
  }
  const { data } = await supabase
    .from('user_business_profiles')
    // '*' : automation_channels n'existe qu'après sa migration, jamais une erreur avant.
    .select('*')
    .eq('user_id', userId)
    .single()
  const modules = (data?.active_modules as string[]) ?? [
    'products','renewals_lrp','downline','goals','calendar_sync',
    'auto_first_order','auto_order','auto_appointment','auto_no_contact',
  ]
  const delays = (data?.automation_delays as Record<string, number>) ?? {}
  const channels = (data?.automation_channels as Record<string, NextActionType>) ?? {}
  const messages = (data?.automation_messages as Record<string, string>) ?? {}
  return { modules, delays, channels, messages }
}

function effectiveDelay(rule: AutomationRule, delays: Record<string, number>): number {
  return delays[rule.id] ?? rule.delayDays
}

async function insertFollowup(
  userId: string,
  clientId: string,
  title: string,
  due: string,
  actionType: NextActionType,
  ruleId?: string,
  appointmentId?: string | null,
  orderId?: string | null,
  messageBody?: string | null,
): Promise<void> {
  // Idempotent : ne crée pas si une relance auto avec même titre existe déjà, non faite ET
  // non annulée (Lot 1.2.1 §10-11) — une relance auto annulée ne doit jamais bloquer
  // indéfiniment la création d'une relance légitime ultérieure du même type.
  const { count } = await supabase
    .from('followups')
    .select('id', { count: 'exact', head: true })
    .eq('user_id',       userId)
    .eq('client_id',     clientId)
    .eq('auto_generated', true)
    .eq('done',          false)
    .is('cancelled_at',  null)
    .eq('title',         title)

  if ((count ?? 0) > 0) return

  await supabase.from('followups').insert({
    user_id:       userId,
    client_id:     clientId,
    title,
    due_date:      due,
    done:          false,
    auto_generated: true,
    action_type:   actionType,
    automation_rule_id: ruleId ?? null,
    appointment_id: appointmentId ?? null,
    // Lot 1.2.1 (suite) — lien vers la commande source (trigger 'order'/'first_order'
    // uniquement) : ON DELETE CASCADE supprime cette relance si la commande est supprimée.
    order_id: orderId ?? null,
    message_body: messageBody?.trim() || null,
  })
}

// ── Plan de relances — choix utilisateur avant création (commandes) ───────────
// Distinct du PostCompletionPlan des RDV (spécifique aux intentions commerciales) :
// ici les items référencent directement un id de AUTOMATION_RULES, catalogué et fixe.

export interface AutomationPlanItem {
  ruleId: string
  create: boolean
  delayDays: number
}
export type AutomationPlan = AutomationPlanItem[]

// Règles pertinentes pour une commande : "Nouvelle commande" toujours, plus
// "Première commande" si c'est le tout premier achat de ce client.
export function getSuggestedRules(isFirstOrder: boolean): AutomationRule[] {
  const triggers: AutoTrigger[] = isFirstOrder ? ['order', 'first_order'] : ['order']
  return AUTOMATION_RULES.filter(r => triggers.includes(r.trigger))
}

// ── Triggers publics ──────────────────────────────────────────────────────────

// Appelé après l'enregistrement d'une commande. Si `plan` est fourni (choix
// explicite de l'utilisateur dans la modale), seules les règles cochées sont
// créées, au délai choisi. Sans `plan`, retombe sur le comportement automatique
// historique (toutes les règles suggérées et actives, au délai configuré).
// `appointmentId` : renseigné lorsque la commande provient d'une clôture/révision de RDV
// (Lot 1.2.1 §11) — trace la relance automatique jusqu'à son RDV déclencheur réel, jamais
// une approximation. Une commande manuelle (hors clôture) le laisse à null.
export async function applyOrderAutomation(
  userId: string,
  clientId: string,
  firstName: string,
  isFirstOrder: boolean,
  plan?: AutomationPlan,
  appointmentId?: string | null,
  orderId?: string | null,
  excludeRuleIds: string[] = [],
  // Canal choisi pour CETTE commande (clôture de RDV) ; sinon celui des réglages, sinon celui de la règle.
  channelOverrides: Record<string, NextActionType> = {},
): Promise<void> {
  try {
    const { modules, delays, channels, messages } = await getAutomationConfig(userId)
    // AUTO-SKIP-1 — relances décochées à la clôture du RDV : jamais créées.
    let rules = getSuggestedRules(isFirstOrder).filter(r => modules.includes(r.moduleKey) && !excludeRuleIds.includes(r.id))
    // CARE-JOURNEY-1 — pendant un accompagnement actif, ses étapes assurent déjà le suivi :
    // seule la vérification de réception (J+3) est conservée, pour éviter deux messages la
    // même semaine. Un plan explicite (choix de l'utilisateur dans la modale) fait foi.
    if (!plan && await hasActiveCareJourney(clientId)) {
      rules = rules.filter(r => !CARE_JOURNEY_SUPERSEDED_RULES.includes(r.id))
    }
    // RUNOUT-1 — abonnement actif : le renouvellement est déjà prévu, pas de « presque fini »
    // automatique (un plan explicite de l'utilisateur fait foi).
    if (!plan && rules.some(r => r.id === 'ord_runout') && await fetchActiveProgramForClient(clientId)) {
      rules = rules.filter(r => r.id !== 'ord_runout')
    }
    for (const rule of rules) {
      const planItem = plan?.find(p => p.ruleId === rule.id)
      const shouldCreate = plan ? !!planItem?.create : true
      if (!shouldCreate) continue
      const delay = plan ? (planItem?.delayDays ?? effectiveDelay(rule, delays)) : effectiveDelay(rule, delays)
      const channel = channelOverrides[rule.id] ?? channels[rule.id] ?? rule.actionType
      await insertFollowup(userId, clientId, renderRuleTitle(rule, firstName, delay), dueDateStr(delay), channel, rule.id, appointmentId, orderId, messages[rule.id] ?? rule.message)
    }
  } catch (e) {
    console.error('[automation.order]', e)
  }
}

// RDV-FOLLOWUP-1/P0 — le trigger 'appointment' (règle appt_j7) n'est plus déclenché depuis
// ensurePostCompletionActions : la relance après RDV passe désormais uniquement par le
// mécanisme "Relance après ce RDV" (AppointmentOutcomeActionPlan.personalFollowup,
// closure_action_key), préremplie par défaut à partir de cette même règle appt_j7 (voir
// app/(app)/appointments/[id]/index.tsx). La règle reste dans AUTOMATION_RULES (source des
// valeurs par défaut + délai global personnalisable via settings-automations.tsx), mais plus
// aucune fonction de ce fichier ne l'utilise pour créer une relance elle-même.

export async function checkNoContact(userId: string): Promise<void> {
  try {
    const { modules, delays, channels, messages } = await getAutomationConfig(userId)
    if (!modules.includes('auto_no_contact')) return

    const rule = AUTOMATION_RULES.find(r => r.id === 'noc_30d')!
    const thresholdDays = effectiveDelay(rule, delays)
    const thresholdDate = new Date(Date.now() - thresholdDays * 86400000).toISOString()

    // Un client jamais encore contacté (last_interaction_at NULL) ne doit être considéré
    // "sans contact" qu'une fois qu'il a lui-même existé plus longtemps que le seuil —
    // sinon un client créé à l'instant est immédiatement traité comme "délaissé".
    const { data: clients } = await supabase
      .from('clients')
      .select('id, first_name, full_name')
      .eq('user_id', userId)
      .is('archived_at', null)
      .or(`last_interaction_at.lt.${thresholdDate},and(last_interaction_at.is.null,created_at.lt.${thresholdDate})`)
      .contains('contact_role', ['customer'])
      .eq('manually_inactive', false)
      .limit(20)

    for (const c of clients ?? []) {
      const prénom = c.first_name || c.full_name.split(' ')[0]
      await insertFollowup(userId, c.id, renderRuleTitle(rule, prénom, thresholdDays), dueDateStr(0), channels[rule.id] ?? rule.actionType, rule.id, null, null, messages[rule.id] ?? rule.message)
    }
  } catch (e) {
    console.error('[automation.noContact]', e)
  }
}
