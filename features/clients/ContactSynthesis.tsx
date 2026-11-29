import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { SOFT_CARD_SHADOW } from '@/shared/theme/elevation'
import { formatDate } from '@/shared/lib/dateFormat'
import { formatMoney } from '@/shared/lib/moneyFormat'
import type { Client, Followup, Interaction, Note, OrderItem, OrderListItem, Recommendation, RecurringProgram } from '@/shared/lib/types'
import type { AppointmentWithContext } from '@/features/appointments/appointmentTypes'
import { hybridLinesFromItems } from '@/features/orders/orderItemService'
import { SubscriptionCard } from './SubscriptionCard'
import { reorderProposedAt } from '@/features/orders/reorderProposal'
import type { ReorderProduct } from '@/features/orders/reorderProposal'

interface Props {
  client: Client
  // Commandes déjà filtrées sur le périmètre net (isOrderNetRevenue) par l'appelant.
  orders: OrderListItem[]
  orderItemsByOrderId: Record<string, OrderItem[]>
  recommendations: Recommendation[]
  notes: Note[]
  interactions: Interaction[]
  appointments: AppointmentWithContext[]
  recurringPrograms: RecurringProgram[]
  followups: Followup[]
  // Nom des marques par id (pour le détail des abonnements par marque).
  brandNames: Record<string, string>
  showPrograms: boolean
  // Bloc "À venir" existant de la fiche, rendu tel quel (null s'il n'y a rien).
  upcoming: ReactNode
  isDesktop: boolean
  onEditExpectations: () => void
  onAddOrder: () => void
  // Proposer de recommander un ou plusieurs produits bientôt finis (message à la cliente).
  onProposeReorder: (products: ReorderProduct[]) => void
  onPlanAppointment: () => void
  onAddNote: () => void
  onOpenHistory: () => void
  onOpenProgram: (programId: string) => void
  // Délai « Bientôt à court » des relances automatiques : estime la fin d'un produit acheté.
  runoutDays: number
}

const MAX_PRODUCTS = 3

export function ContactSynthesis(props: Props) {
  const { client, orders, orderItemsByOrderId, recommendations, notes, interactions, appointments, recurringPrograms, followups, brandNames, showPrograms, upcoming, isDesktop } = props
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const locale = i18n.language === 'fr' ? 'fr-FR' : 'en-US'
  const fmt = (d: string) => formatDate(d, locale)

  const sortedOrders = useMemo(() => [...orders].sort((a, b) => b.order_date.localeCompare(a.order_date)), [orders])
  const ordersTotal = orders.reduce((sum, o) => sum + (o.amount ?? 0), 0)
  const hasAmounts = orders.some(o => o.amount != null)
  const ordersWithAmount = orders.filter(o => o.amount != null)
  const averageBasket = ordersWithAmount.length > 0 ? ordersTotal / ordersWithAmount.length : null
  const todayStr = new Date().toISOString().slice(0, 10)
  const addDays = (date: string, days: number) => { const d = new Date(`${date.slice(0, 10)}T12:00:00`); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10) }

  // Dates courtes dans les cases "En bref" (jour/mois, + année si différente) : jamais tronquées.
  const fmtShort = (d: string) => {
    const date = new Date(d.length <= 10 ? `${d}T12:00:00` : d)
    const sameYear = date.getFullYear() === new Date().getFullYear()
    return date.toLocaleDateString(locale, sameYear ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', year: '2-digit' })
  }

  const activePrograms = recurringPrograms.filter(p => p.status === 'active')
  const nextProgramDate = activePrograms
    .filter(p => p.next_occurrence_date)
    .map(p => p.next_occurrence_date as string)
    .sort()[0] ?? null
  // Plusieurs abonnements : "Zinzino 1 · doTERRA 1" (marques du programme), "sans marque" sinon.
  const programsByBrandLabel = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of activePrograms) {
      const name = (p.brand_id && brandNames[p.brand_id]) || t('brands.filter_none')
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return [...counts.entries()].map(([name, n]) => `${name} ${n}`).join(' · ')
  }, [activePrograms, brandNames, t])

  // Même définition que refresh_client_activity (base) : RDV réalisé, échange terminé, relance faite.
  const lastContact = useMemo(() => {
    const candidates: { date: string; label: string }[] = []
    for (const i of interactions) {
      if (i.completed_at) candidates.push({ date: i.completed_at, label: t(`interaction_types.${i.interaction_type}`) })
    }
    for (const a of appointments) {
      if (a.status === 'completed') candidates.push({ date: a.start_at, label: t('clients.synthesis_contact_appointment') })
    }
    for (const f of followups) {
      if (f.done) candidates.push({ date: f.updated_at ?? f.created_at, label: t('clients.synthesis_contact_followup') })
    }
    return candidates.sort((a, b) => b.date.localeCompare(a.date))[0] ?? null
  }, [interactions, appointments, followups, t])

  const nowIso = new Date().toISOString()
  const keptAppointments = appointments.filter(a => a.status !== 'cancelled')
  const lastPastAppointment = keptAppointments
    .filter(a => a.start_at <= nowIso)
    .sort((a, b) => b.start_at.localeCompare(a.start_at))[0] ?? null

  // ── Carte Commandes : abonnements (par programme) + achats ponctuels ─────────────────────
  const programSummaries = useMemo(() => activePrograms.map(p => {
    const programOrders = sortedOrders.filter(ord => ord.recurring_program_id === p.id)
    const template = (p.renewal_products ?? []).filter(l => l.name?.trim())
    const lastLines = programOrders[0] ? hybridLinesFromItems(programOrders[0], orderItemsByOrderId[programOrders[0].id]) : []
    const lines = template.length > 0 ? template : lastLines
    const nextAmount = template.length > 0
      ? template.reduce((sum, l) => sum + (l.price ?? 0) * Math.max(1, l.qty), 0)
      : programOrders[0]?.amount ?? null
    const firstAmount = programOrders.length > 0 ? programOrders[programOrders.length - 1].amount : null
    return {
      program: p,
      name: p.label || (p.brand_id && brandNames[p.brand_id]) || t('clients.synthesis_subscription_default'),
      brand: p.brand_id ? brandNames[p.brand_id] ?? null : null,
      products: lines.map(l => l.name).filter(Boolean),
      nextAmount,
      // « 1er mois 136 €, puis 49 €/mois » quand la commande type diffère de la première commande.
      firstAmount: template.length > 0 && firstAmount != null && nextAmount != null && Math.abs(firstAmount - nextAmount) > 0.5 ? firstAmount : null,
    }
  }), [activePrograms, sortedOrders, orderItemsByOrderId, brandNames, t])

  const oneOffProducts = useMemo(() => {
    const oneOff = sortedOrders.filter(ord => !ord.recurring_program_id)
    const counts = new Map<string, number>()
    for (const ord of oneOff) {
      for (const line of hybridLinesFromItems(ord, orderItemsByOrderId[ord.id])) {
        const key = line.name.trim().toLowerCase()
        if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
    const seen = new Set<string>()
    const list: { name: string; qty: number; price: number | null; date: string; runout: string; repeat: boolean }[] = []
    for (const ord of oneOff) {
      for (const line of hybridLinesFromItems(ord, orderItemsByOrderId[ord.id])) {
        const key = line.name.trim().toLowerCase()
        if (!key || seen.has(key)) continue
        seen.add(key)
        list.push({
          name: line.name, qty: Math.max(1, line.qty), price: line.price ?? null, date: ord.order_date,
          runout: addDays(ord.order_date, props.runoutDays), repeat: (counts.get(key) ?? 0) >= 2,
        })
        if (list.length >= MAX_PRODUCTS) return list
      }
    }
    return list
  }, [sortedOrders, orderItemsByOrderId, props.runoutDays])

  const reorderSoon = addDays(todayStr, 7)
  const endingProducts = oneOffProducts.filter(p => p.runout <= reorderSoon)
  const toReorder = (p: { name: string; date: string; runout: string }): ReorderProduct => ({ name: p.name, orderDate: p.date, runout: p.runout })
  const endingNotProposed = endingProducts.filter(p => !reorderProposedAt(toReorder(p), interactions))

  // Produits : lignes des commandes les plus récentes, complétées par les recommandations.
  const products = useMemo(() => {
    const seen = new Set<string>()
    const list: { name: string; meta: string }[] = []
    for (const order of sortedOrders) {
      for (const line of hybridLinesFromItems(order, orderItemsByOrderId[order.id])) {
        const key = line.name.trim().toLowerCase()
        if (!key || seen.has(key)) continue
        seen.add(key)
        list.push({ name: line.name, meta: t('clients.synthesis_product_ordered', { date: fmt(order.order_date) }) })
        if (list.length >= MAX_PRODUCTS) return list
      }
    }
    for (const rec of recommendations) {
      const key = rec.product_name.trim().toLowerCase()
      if (!key || seen.has(key)) continue
      seen.add(key)
      const date = rec.recommendation_date ?? rec.created_at
      list.push({ name: rec.product_name, meta: t('clients.synthesis_product_recommended', { date: fmt(date) }) })
      if (list.length >= MAX_PRODUCTS) break
    }
    return list
  }, [sortedOrders, orderItemsByOrderId, recommendations, t, locale])

  // Dernier échange : même règle que « Dernier contact » (RDV réalisé, échange terminé, relance
  // faite), plus les notes — les deux cases ne se contredisent plus.
  const lastExchange = useMemo(() => {
    const candidates: { date: string; text: string }[] = []
    const lastNote = [...notes].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
    if (lastNote) candidates.push({ date: lastNote.created_at, text: lastNote.content })
    for (const i of interactions) {
      if (i.completed_at) candidates.push({ date: i.completed_at, text: i.summary || i.notes_brutes || i.subject || t(`interaction_types.${i.interaction_type}`) })
    }
    for (const f of followups) {
      if (f.done) candidates.push({ date: f.updated_at ?? f.created_at, text: `${t('clients.synthesis_contact_followup')} · ${f.title ?? f.content ?? ''}` })
    }
    for (const a of appointments) {
      if (a.status === 'completed') candidates.push({ date: a.start_at, text: `${t('clients.synthesis_contact_appointment')} · ${a.title}` })
    }
    return candidates.sort((a, b) => b.date.localeCompare(a.date))[0] ?? null
  }, [notes, interactions, followups, appointments, t])
  const isPartner = client.contact_role.includes('distributor') || client.contact_role.includes('leader')

  const hasExpectations = !!(client.expectation_goals || client.contact_preference || client.expectation_habits || client.next_exchange_questions)
  const questions = (client.next_exchange_questions ?? '').split('\n').map(q => q.trim()).filter(Boolean)
  const firstName = client.first_name || client.full_name.split(' ')[0]

  const tile = (label: string, value: string, meta: ReactNode, empty: boolean) => (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={[styles.tileValue, empty && styles.tileValueEmpty]} numberOfLines={1}>{value}</Text>
      {meta}
    </View>
  )
  const tileMeta = (text: string) => <Text style={styles.tileMeta} numberOfLines={2}>{text}</Text>
  const tileLink = (text: string, onPress: () => void) => (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7}><Text style={styles.linkText}>+ {text}</Text></TouchableOpacity>
  )

  const emptyCard = (title: string, text: string, cta: string, onPress: () => void) => (
    <View style={[styles.card, styles.emptyCard]}>
      <View style={styles.emptyCardText}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.mutedText}>{text}</Text>
      </View>
      <TouchableOpacity style={styles.outlineBtn} onPress={onPress} activeOpacity={0.8}>
        <Text style={styles.outlineBtnText}>{cta}</Text>
      </TouchableOpacity>
    </View>
  )

  return (
    <View style={styles.root}>
      {/* ── En bref ── */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('clients.synthesis_overview')}</Text>
        <View style={styles.tilesRow}>
          {/* Dernier contact : la date ET ce que c'était (même calcul que la base : RDV réalisé,
              échange terminé ou relance faite), pour retrouver l'événement dans l'Activité. */}
          {tile(
            t('clients.synthesis_last_contact'),
            lastContact ? fmtShort(lastContact.date) : '—',
            tileMeta(lastContact ? lastContact.label : t('clients.synthesis_never_contacted')),
            !lastContact,
          )}
          {tile(
            t('clients.synthesis_orders'),
            orders.length > 0 && hasAmounts ? formatMoney(ordersTotal, locale) : String(orders.length),
            sortedOrders[0]
              ? tileMeta([
                  t('clients.synthesis_orders_count', { count: orders.length }),
                  averageBasket != null && orders.length > 1 ? t('clients.synthesis_average_basket', { amount: formatMoney(averageBasket, locale) }) : null,
                  t('clients.synthesis_last_order', { date: fmtShort(sortedOrders[0].order_date) }),
                ].filter(Boolean).join(' · '))
              : tileLink(t('clients.synthesis_record'), props.onAddOrder),
            orders.length === 0,
          )}
          {tile(
            t('clients.synthesis_appointments'),
            String(keptAppointments.length),
            lastPastAppointment
              ? tileMeta(t('clients.synthesis_last_on', { date: fmtShort(lastPastAppointment.start_at) }))
              : tileLink(t('clients.synthesis_plan'), props.onPlanAppointment),
            keptAppointments.length === 0,
          )}
          {isPartner || client.referrals_count ? tile(
            t('clients.synthesis_referrals'),
            String(client.referrals_count ?? 0),
            tileMeta(''),
            !client.referrals_count,
          ) : null}
        </View>
      </View>

      <View style={[styles.columns, isDesktop && styles.columnsDesktop]}>
        {/* ── Ses attentes ── */}
        <View style={[styles.column, isDesktop && styles.columnDesktop]}>
          {hasExpectations ? (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>🎯 {t('clients.expectations_title')}</Text>
                <TouchableOpacity onPress={props.onEditExpectations} activeOpacity={0.7}>
                  <Text style={styles.linkText}>{t('common.edit')} ›</Text>
                </TouchableOpacity>
              </View>
              {client.expectation_goals ? <Text style={styles.quote}>« {client.expectation_goals} »</Text> : null}
              {client.contact_preference ? <Text style={styles.mutedText}>📞 {client.contact_preference}</Text> : null}
              {client.expectation_habits ? <Text style={styles.mutedText} numberOfLines={3}>⏱ {client.expectation_habits}</Text> : null}
              {questions.length > 0 ? (
                <View style={styles.questionsBox}>
                  <Text style={styles.questionsTitle}>{t('clients.expectations_questions_short')}</Text>
                  {questions.map((q, i) => <Text key={i} style={styles.questionText}>• {q}</Text>)}
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>🎯 {t('clients.expectations_title')}</Text>
              <Text style={styles.mutedText}>{t('clients.expectations_empty_hint', { name: firstName })}</Text>
              <TouchableOpacity style={styles.primaryBtn} onPress={props.onEditExpectations} activeOpacity={0.85}>
                <Text style={styles.primaryBtnText}>+ {t('clients.expectations_add')}</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        <View style={[styles.column, isDesktop && styles.columnDesktop]}>
          {/* ── À venir ── */}
          {upcoming ?? emptyCard(`📆 ${t('clients.upcoming_title')}`, t('clients.synthesis_nothing_planned'), `📅 ${t('clients.synthesis_plan_appointment')}`, props.onPlanAppointment)}

        </View>
      </View>

      {/* ── Commandes : abonnements + achats ponctuels ── */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>🛒 {t('clients.synthesis_orders')}</Text>
          <View style={styles.headerActions}>
            {orders.length > 0 && hasAmounts ? (
              <Text style={styles.listMeta}>{formatMoney(ordersTotal, locale)} · {t('clients.synthesis_orders_count', { count: orders.length })}</Text>
            ) : null}
            <TouchableOpacity style={styles.smallBtn} onPress={props.onAddOrder} activeOpacity={0.8}>
              <Text style={styles.smallBtnText}>＋ {t('clients.synthesis_order_short')}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {orders.length === 0 && programSummaries.length === 0 ? (
          <Text style={styles.mutedText}>{t('clients.synthesis_no_orders_yet')}</Text>
        ) : null}

        {showPrograms && programSummaries.length > 0 ? (
          <View style={styles.orderSection}>
            <Text style={styles.orderSectionTitle}>🔄 {t('clients.synthesis_subscription_section', { count: programSummaries.length })}</Text>
            {programSummaries.map(ps => (
              <SubscriptionCard key={ps.program.id} program={ps.program} orders={orders} onOpen={() => props.onOpenProgram(ps.program.id)} />
            ))}
          </View>
        ) : null}

        {oneOffProducts.length > 0 ? (
          <View style={styles.orderSection}>
            <View style={styles.orderSectionHeader}>
              <Text style={styles.orderSectionTitle}>🛍️ {t('clients.synthesis_one_off_section')}</Text>
              {endingNotProposed.length >= 2 ? (
                <TouchableOpacity style={styles.smallBtnSolid} onPress={() => props.onProposeReorder(endingNotProposed.map(toReorder))} activeOpacity={0.85}>
                  <Text style={styles.smallBtnSolidText}>{t('clients.synthesis_reorder_all', { count: endingNotProposed.length })}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {oneOffProducts.map((p, i) => {
              const ending = p.runout <= reorderSoon
              const proposedAt = ending ? reorderProposedAt(toReorder(p), interactions) : null
              return (
                <View key={i} style={styles.oneOffRow}>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={styles.listText} numberOfLines={1}>{p.name}</Text>
                    <Text style={styles.listMeta}>
                      {[
                        p.price != null ? `${p.qty} × ${formatMoney(p.price, locale)}` : `${p.qty} ×`,
                        t('clients.synthesis_ordered_on', { date: fmtShort(p.date) }),
                        t(ending ? 'clients.synthesis_ended_around' : 'clients.synthesis_ends_around', { date: fmtShort(p.runout) }),
                      ].join(' · ')}
                    </Text>
                    {p.repeat && programSummaries.length === 0 ? <Text style={styles.hintText}>💡 {t('clients.synthesis_suggest_subscription')}</Text> : null}
                  </View>
                  {ending ? (
                    <TouchableOpacity style={proposedAt ? styles.proposedBtn : styles.smallBtn} onPress={() => props.onProposeReorder([toReorder(p)])} activeOpacity={0.8}>
                      <Text style={proposedAt ? styles.proposedBtnText : styles.smallBtnText}>
                        {proposedAt ? `✓ ${t('clients.synthesis_reorder_proposed', { date: fmtShort(proposedAt) })}` : t('clients.synthesis_reorder')}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              )
            })}
          </View>
        ) : null}

        {orders.length > 0 ? (
          <TouchableOpacity onPress={props.onAddOrder} activeOpacity={0.7} style={{ alignSelf: 'flex-end' }}>
            <Text style={styles.linkText}>{t('clients.synthesis_all_orders')} ›</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* ── Dernier échange ── */}
      {lastExchange ? (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>📝 {t('clients.synthesis_last_exchange', { date: fmt(lastExchange.date) })}</Text>
            <TouchableOpacity onPress={props.onOpenHistory} activeOpacity={0.7}>
              <Text style={styles.linkText}>{t('clients.synthesis_history')} ›</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.mutedText} numberOfLines={3}>{lastExchange.text}</Text>
        </View>
      ) : emptyCard(`📝 ${t('clients.synthesis_last_exchange_empty')}`, t('clients.synthesis_no_note'), `📝 ${t('clients.synthesis_add_note')}`, props.onAddNote)}
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { gap: 14 },
    card: { backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.cardBorder, padding: 18, gap: 10, ...SOFT_CARD_SHADOW },
    cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    cardTitle: { fontSize: 15, fontFamily: fonts.bold, color: colors.text, flexShrink: 1 },
    emptyCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
    emptyCardText: { gap: 4, flexShrink: 1, minWidth: 160 },
    tilesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    tile: { flexGrow: 1, flexBasis: 130, backgroundColor: colors.surface, borderRadius: 12, padding: 12, gap: 3 },
    tileLabel: { fontSize: 12, fontFamily: fonts.body, color: colors.textSecondary },
    tileValue: { fontSize: 17, fontFamily: fonts.bold, color: colors.text },
    tileValueEmpty: { color: colors.textTertiary },
    tileMeta: { fontSize: 12, fontFamily: fonts.body, color: colors.textSecondary, minHeight: 16 },
    columns: { gap: 14 },
    columnsDesktop: { flexDirection: 'row', alignItems: 'flex-start' },
    column: { gap: 14 },
    columnDesktop: { flex: 1, minWidth: 0 },
    quote: { fontSize: 14, lineHeight: 21, fontFamily: fonts.body, fontStyle: 'italic', color: colors.text },
    mutedText: { fontSize: 13, lineHeight: 19, fontFamily: fonts.body, color: colors.textSecondary },
    questionsBox: { backgroundColor: colors.warningLight, borderRadius: 12, padding: 12, gap: 4 },
    questionsTitle: { fontSize: 11.5, fontFamily: fonts.bold, color: colors.warning, textTransform: 'uppercase', letterSpacing: 0.4 },
    questionText: { fontSize: 13, fontFamily: fonts.body, color: colors.text },
    listRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
    listText: { fontSize: 13, fontFamily: fonts.medium, color: colors.text, flexShrink: 1 },
    listMeta: { fontSize: 12, fontFamily: fonts.body, color: colors.textSecondary },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' },
    smallBtn: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primaryLight },
    smallBtnText: { fontSize: 12.5, fontFamily: fonts.semibold, color: colors.primary },
    orderSection: { gap: 8, paddingTop: 4 },
    orderSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
    smallBtnSolid: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.primary },
    smallBtnSolidText: { fontSize: 12.5, fontFamily: fonts.semibold, color: colors.onPrimary },
    proposedBtn: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgDim },
    proposedBtnText: { fontSize: 12.5, fontFamily: fonts.medium, color: colors.textSecondary },
    orderSectionTitle: { fontSize: 11.5, fontFamily: fonts.bold, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4 },
    programRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.secondaryLight },
    oneOffRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border },
    hintText: { fontSize: 12, fontFamily: fonts.medium, color: colors.tertiary },
    linkText: { fontSize: 12.5, fontFamily: fonts.semibold, color: colors.primary },
    primaryBtn: { alignSelf: 'flex-start', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 10, backgroundColor: colors.primaryAction },
    primaryBtnText: { fontSize: 13, fontFamily: fonts.semibold, color: colors.onPrimary },
    outlineBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    outlineBtnText: { fontSize: 13, fontFamily: fonts.semibold, color: colors.text },
  })
}
