import { useEffect, useMemo, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { formatMoney } from '@/shared/lib/moneyFormat'
import type { Brand, OrderListItem, RecurringProgram, RecurringProgramOccurrence } from '@/shared/lib/types'
import { useAppConfig } from '@/features/settings/AppConfigProvider'
import { useBrands } from '@/features/brands/useBrands'
import { programTitleForBrand } from '@/features/brands/programNaming'
import { getOrdersByRecurringProgram } from '@/features/orders/orderService'
import { hybridLinesFromItems } from '@/features/orders/orderItemService'
import { fetchProgramById } from './recurringProgramService'
import { fetchOccurrencesForProgram } from './recurringOccurrenceService'
import { getLrpFrequencyLabel } from './lrpProgramService'

// Carte « abonnement » unique, affichée à l'identique partout sur la fiche contact (Synthèse,
// onglet Commandes, Profil, fenêtre d'une commande) ; « Modifier › » ouvre toujours la page de
// l'abonnement.
export function SubscriptionCard({ program, orders, brand, compact = false, onOpen }: {
  program: RecurringProgram
  // Commandes du contact (ou du programme) ; chargées si absentes.
  orders?: OrderListItem[]
  brand?: Pick<Brand, 'name' | 'program_name'> | null
  compact?: boolean
  onOpen?: () => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'fr' ? 'fr-FR' : 'en-US'
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const { getLrpName } = useAppConfig()
  const { brands } = useBrands()
  const [loadedOrders, setLoadedOrders] = useState<OrderListItem[] | null>(null)
  const [occurrences, setOccurrences] = useState<RecurringProgramOccurrence[]>([])
  useEffect(() => {
    let alive = true
    fetchOccurrencesForProgram(program.id).then(list => { if (alive) setOccurrences(list) }).catch(() => {})
    return () => { alive = false }
  }, [program.id, program.next_occurrence_date])

  useEffect(() => {
    if (orders) return
    let alive = true
    getOrdersByRecurringProgram(program.id).then(list => { if (alive) setLoadedOrders(list) }).catch(() => {})
    return () => { alive = false }
  }, [orders, program.id])

  const programOrders = (orders ?? loadedOrders ?? [])
    .filter(o => o.recurring_program_id === program.id && !o.cancelled_at)
    .sort((a, b) => b.order_date.localeCompare(a.order_date))
  const resolvedBrand = brand ?? brands.find(b => b.id === program.brand_id) ?? null
  const template = (program.renewal_products ?? []).filter(l => l.name?.trim())
  const lastLines = programOrders[0] ? hybridLinesFromItems(programOrders[0], undefined) : []
  const lines = template.length > 0 ? template : lastLines
  const nextAmount = template.length > 0
    ? template.reduce((sum, l) => sum + (l.price ?? 0) * Math.max(1, l.qty), 0)
    : programOrders[0]?.amount ?? null
  const firstAmount = programOrders.length > 0 ? programOrders[programOrders.length - 1].amount : null
  const showFirstThen = template.length > 0 && firstAmount != null && nextAmount != null && Math.abs(firstAmount - nextAmount) > 0.5
  const fmtDay = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' })
  const open = onOpen ?? (() => router.push(`/(app)/recurring-programs/${program.id}` as any))

  const byDate = [...occurrences].sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date))
  const nextIndex = byDate.findIndex(o => o.status === 'scheduled')
  const doneCount = byDate.filter(o => o.status === 'confirmed').length
  const monthLimit = program.end_mode === 'occurrence_limit' ? program.occurrence_limit : null
  const monthLine = byDate.length === 0 ? null
    : nextIndex >= 0
      ? `${t('subscription_card.month_upcoming', { n: nextIndex + 1 })}${monthLimit ? ` / ${monthLimit}` : ''} · ${t('subscription_card.months_done', { count: doneCount })}`
      : t('subscription_card.months_done', { count: doneCount })

  const meta = [
    program.status === 'active'
      ? (program.next_occurrence_date ? t('subscription_card.next_on', { date: fmtDay(program.next_occurrence_date) }) : null)
      : t(`lrp_statuses.${program.status}`),
    nextAmount != null && nextAmount > 0 ? `~${formatMoney(nextAmount, locale)}` : null,
    t(program.renewal_mode === 'company_auto' ? 'subscription_card.renewal_auto' : 'subscription_card.renewal_manual'),
  ].filter(Boolean).join(' · ')

  return (
    <TouchableOpacity style={[styles.card, compact && styles.cardCompact]} onPress={open} activeOpacity={0.8}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={styles.title} numberOfLines={1}>🔄 {programTitleForBrand(resolvedBrand, getLrpName(), program.label)}</Text>
        {!compact ? <Text style={styles.meta}>{getLrpFrequencyLabel(program.frequency_value, program.frequency_unit, t)}</Text> : null}
        <Text style={styles.meta}>{meta}</Text>
        {monthLine ? <Text style={styles.monthLine}>📆 {monthLine}</Text> : null}
        {lines.length > 0 ? <Text style={styles.meta} numberOfLines={compact ? 1 : 2}>{lines.map(l => l.name).join(' · ')}</Text> : null}
        {!compact && showFirstThen ? (
          <Text style={styles.meta}>{t('clients.synthesis_first_then', { first: formatMoney(firstAmount!, locale), next: formatMoney(nextAmount!, locale) })}</Text>
        ) : null}
        {!compact && program.loyalty_percent != null ? (
          <Text style={styles.meta}>⭐ {t('clients.fields.lrp_loyalty_percent')} : {program.loyalty_percent} %</Text>
        ) : null}
      </View>
      <Text style={styles.link}>{t('common.edit')} ›</Text>
    </TouchableOpacity>
  )
}

// Même carte, à partir du seul identifiant de l'abonnement (ex. fenêtre d'une commande).
export function SubscriptionCardById({ programId, compact, onOpen }: { programId: string; compact?: boolean; onOpen?: () => void }) {
  const { colors } = useTheme()
  const [program, setProgram] = useState<RecurringProgram | null>(null)
  useEffect(() => {
    let alive = true
    fetchProgramById(programId).then(p => { if (alive) setProgram(p) }).catch(() => {})
    return () => { alive = false }
  }, [programId])
  if (!program) return <ActivityIndicator size="small" color={colors.primary} />
  return <SubscriptionCard program={program} compact={compact} onOpen={onOpen} />
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.secondaryLight, borderWidth: 1, borderColor: colors.border },
    cardCompact: { paddingVertical: 10 },
    title: { fontSize: 14, fontFamily: fonts.semibold, color: colors.text },
    meta: { fontSize: 12.5, fontFamily: fonts.body, color: colors.textSecondary },
    monthLine: { fontSize: 12.5, fontFamily: fonts.semibold, color: colors.primary },
    link: { fontSize: 13, fontFamily: fonts.semibold, color: colors.primary },
  })
}
