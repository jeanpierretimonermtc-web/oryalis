import type { TFunction } from 'i18next'
import type { Interaction, InteractionType } from '@/shared/lib/types'
import { createInteraction } from '@/features/interactions/interactionService'

export interface ReorderProduct {
  name: string
  orderDate: string
  runout: string
}

const SUPPORTED_LANGUAGES = ['fr', 'en']

// Le message part dans la langue du contact ; à défaut, dans celle de l'app.
export function reorderMessageLanguage(contactLanguage: string | null | undefined, appLanguage: string): string {
  const contact = (contactLanguage ?? '').slice(0, 2).toLowerCase()
  if (SUPPORTED_LANGUAGES.includes(contact)) return contact
  const app = appLanguage.slice(0, 2).toLowerCase()
  return SUPPORTED_LANGUAGES.includes(app) ? app : 'en'
}

// `tMessage` est fixé sur la langue du message (i18n.getFixedT), pas sur celle de l'app.
export function buildReorderMessage(tMessage: TFunction, language: string, products: ReorderProduct[], clientFirstName: string, advisorName: string): string {
  const locale = language === 'fr' ? 'fr-FR' : 'en-US'
  // Date de la plus ancienne des commandes concernées : juste, que le produit soit fini ou presque.
  const oldest = [...products].sort((a, b) => a.orderDate.localeCompare(b.orderDate))[0]
  const date = oldest ? new Date(`${oldest.orderDate.slice(0, 10)}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'long' }) : ''
  return tMessage('reorder.message', {
    name: clientFirstName,
    products: products.map(p => p.name).join(', '),
    date,
    me: advisorName.split(' ')[0] || advisorName,
  })
}

// Proposition déjà envoyée pour ce produit depuis sa dernière commande : un échange envoyé
// après la commande dont le message cite le produit (les noms de produits ne dépendent pas de la langue).
export function reorderProposedAt(product: ReorderProduct, interactions: Interaction[]): string | null {
  const name = product.name.trim().toLowerCase()
  if (!name) return null
  const sent = interactions
    .filter(i => i.completion_result === 'sent' && i.completed_at && i.completed_at.slice(0, 10) >= product.orderDate.slice(0, 10))
    .filter(i => `${i.summary ?? ''} ${i.subject ?? ''}`.toLowerCase().includes(name))
    .map(i => i.completed_at as string)
    .sort()
  return sent.length > 0 ? sent[sent.length - 1] : null
}

export async function recordReorderProposal(userId: string, clientId: string, channel: InteractionType, subject: string, message: string | null): Promise<Interaction> {
  const now = new Date().toISOString()
  return createInteraction(userId, {
    client_id: clientId,
    interaction_type: channel,
    scheduled_at: now,
    completed_at: now,
    subject,
    summary: message,
    completion_result: 'sent',
  })
}
