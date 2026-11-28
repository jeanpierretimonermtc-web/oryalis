import type { AppointmentOutcome } from './appointmentTypes'

// Résultat d'un RDV vu comme deux questions (côté produits / devenir partenaire). Le modèle
// stocké reste outcome + other_outcomes ; ces helpers font la traduction dans les deux sens.
export type ProductAnswer = 'bought' | 'interested' | 'not_now' | 'none'
export type PartnerAnswer = 'recruited' | 'interested' | 'not_interested' | 'none'
export type PurchaseType = 'simple' | 'subscription' | 'member'

export interface AnswerSummaryInput {
  product: ProductAnswer | null
  partner: PartnerAnswer | null
  purchaseType: PurchaseType | null
  productInterests: string[]
  productInterestOther: string
  partnerInterests: string[]
  partnerInterestOther: string
}

type Translate = (key: string, opts?: any) => string

export function buildAnswerSentence(t: Translate, name: string, a: AnswerSummaryInput): string | null {
  if (!a.product && !a.partner) return null
  const withDetail = (text: string, detail: string[]) => detail.length > 0 ? `${text} (${detail.join(', ').toLowerCase()})` : text
  const productDetail = a.product === 'bought' && a.purchaseType ? [t(`appointments.purchase_${a.purchaseType}`)]
    : a.product === 'interested' ? a.productInterests.filter(c => c !== 'other').map(c => t(`outcome_interest_kinds.${c}`))
      .concat(a.productInterests.includes('other') && a.productInterestOther.trim() ? [a.productInterestOther.trim()] : [])
    : []
  const partnerDetail = a.partner === 'recruited' || a.partner === 'interested'
    ? a.partnerInterests.filter(c => c !== 'other').map(c => t(`appointments.partner_interest_${c}`))
      .concat(a.partnerInterests.includes('other') && a.partnerInterestOther.trim() ? [a.partnerInterestOther.trim()] : [])
    : []
  const parts = [
    a.product && a.product !== 'none' ? withDetail(t(`appointments.summary_product_${a.product}`), productDetail) : null,
    a.partner && a.partner !== 'none' ? withDetail(t(`appointments.summary_partner_${a.partner}`), partnerDetail) : null,
  ].filter(Boolean)
  return parts.length > 0
    ? t('appointments.summary_sentence', { name, parts: parts.join(t('appointments.summary_and')) })
    : t('appointments.summary_nothing')
}

export function answersFromOutcomes(primary: AppointmentOutcome | null, others: AppointmentOutcome[]): { product: ProductAnswer | null; partner: PartnerAnswer | null } {
  if (primary === 'other') return { product: 'none', partner: 'none' }
  const all = [primary, ...others]
  const product: ProductAnswer | null = all.includes('sale_completed') ? 'bought'
    : all.includes('interested') ? 'interested'
    : all.includes('not_interested') ? 'not_now'
    : null
  const partner: PartnerAnswer | null = all.includes('partner_recruited') ? 'recruited'
    : all.includes('partner_potential') ? 'interested'
    : null
  return { product, partner }
}

// Phrase de bilan d'un RDV clôturé, à partir de son contexte enregistré.
export interface StoredOutcomeContext {
  outcome: AppointmentOutcome | null
  other_outcomes?: AppointmentOutcome[] | null
  outcome_other_label?: string | null
  product_purchase_type?: PurchaseType | null
  product_interests?: string[] | null
  product_interest_other?: string | null
  partner_interests?: string[] | null
  partner_interest_other?: string | null
}
export function summarizeStoredOutcome(t: Translate, name: string, ctx: StoredOutcomeContext): string | null {
  if (!ctx.outcome || ctx.outcome === 'follow_up_required') return null
  if (ctx.outcome === 'other') return ctx.outcome_other_label ?? null
  const answers = answersFromOutcomes(ctx.outcome, ctx.other_outcomes ?? [])
  return buildAnswerSentence(t, name, {
    product: answers.product,
    partner: answers.partner,
    purchaseType: ctx.product_purchase_type ?? null,
    productInterests: ctx.product_interests ?? [],
    productInterestOther: ctx.product_interest_other ?? '',
    partnerInterests: ctx.partner_interests ?? [],
    partnerInterestOther: ctx.partner_interest_other ?? '',
  })
}
