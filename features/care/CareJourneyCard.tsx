import { useEffect, useMemo, useRef, useState } from 'react'
import { ChannelIcon, ChannelLabel } from '@/shared/components/ui/ChannelIcon'
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { formatDate } from '@/shared/lib/dateFormat'
import { MessageModal } from '@/shared/components/ui/MessageModal'
import type { MessageTemplate } from '@/features/messages/templates'
import { useEntitlements } from '@/features/subscriptions/useEntitlements'
import type { CareJourney, Client, Followup } from '@/shared/lib/types'
import { CARE_CHANNEL_ICON } from './careTemplates'
import type { CareChannel } from './careTemplates'
import { stopCareJourney } from './careJourneyService'
import { CareJourneyStartModal } from './CareJourneyStartModal'
import { CareStepSheet } from './CareStepSheet'

const PAID_PLANS = ['pro', 'cabinet', 'advisor', 'leader', 'enterprise']

interface Props {
  client: Client
  userId: string
  advisorName: string
  journey: CareJourney | null
  steps: Followup[]
  // Clôture d'une étape : même FollowupCompletionModal que le reste de la fiche (géré par l'appelant).
  onCompleteStep: (step: Followup) => void
  onChanged: () => void
  // Relance déjà affichée comme « Prochaine action » sur la fiche : pas répétée ici.
  nextActionFollowupId?: string | null
  // Envoi d'une étape par le parcours commun des relances (envoi → attente → réponse).
  onSendStep?: (step: Followup) => void
}

export function CareJourneyCard({ client, userId, advisorName, journey, steps, onCompleteStep, onChanged, nextActionFollowupId, onSendStep }: Props) {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const locale = i18n.language === 'fr' ? 'fr-FR' : 'en-US'
  const { plan, loading: planLoading } = useEntitlements()

  const [startOpen, setStartOpen] = useState(false)
  const [messageStep, setMessageStep] = useState<Followup | null>(null)
  const [openStepId, setOpenStepId] = useState<string | null>(null)
  const [cheer, setCheer] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const fmt = (d: string) => formatDate(`${d.slice(0, 10)}T12:00:00`, locale)
  const isActive = journey?.status === 'active'
  const pending = steps.filter(s => !s.done && !s.cancelled_at)
  const next = isActive ? pending[0] ?? null : null
  const doneCount = steps.filter(s => s.done).length
  const openStep = openStepId ? steps.find(s => s.id === openStepId) ?? null : null

  // Petit encouragement quand une étape vient d'être validée (jamais au premier affichage).
  const prevDoneRef = useRef<{ journeyId: string; done: number } | null>(null)
  useEffect(() => {
    if (!journey) return
    const prev = prevDoneRef.current
    prevDoneRef.current = { journeyId: journey.id, done: doneCount }
    if (!prev || prev.journeyId !== journey.id || doneCount <= prev.done) return
    const name = client.first_name || client.full_name
    setCheer(pending.length === 0
      ? t('care.cheer_finished', { name })
      : t('care.cheer_step', { done: doneCount, total: steps.length, name }))
    const timer = setTimeout(() => setCheer(''), 6000)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journey?.id, doneCount])

  const messageTemplate = useMemo<MessageTemplate | null>(() => messageStep ? {
    id: `care-${messageStep.id}`,
    category: 'suivi',
    channel: 'all',
    name: messageStep.title ?? '',
    body: messageStep.message_body ?? '',
  } : null, [messageStep?.id, messageStep?.title, messageStep?.message_body])

  if (planLoading) return null

  async function handleStop() {
    if (!journey) return
    setStopping(true)
    setErrorMsg('')
    try {
      await stopCareJourney(journey.id)
      setConfirmStop(false)
      setExpanded(false)
      onChanged()
    } catch (e) {
      console.error('[care.stop]', e)
      setErrorMsg(t('care.error'))
    } finally {
      setStopping(false)
    }
  }

  const startModal = (
    <CareJourneyStartModal
      visible={startOpen}
      onClose={() => setStartOpen(false)}
      client={client}
      userId={userId}
      advisorName={advisorName}
      onStarted={() => { setStartOpen(false); onChanged() }}
    />
  )

  const stepSheet = openStep ? (
    <CareStepSheet
      step={openStep}
      position={steps.findIndex(s => s.id === openStep.id) + 1}
      total={steps.length}
      onClose={() => setOpenStepId(null)}
      onChanged={onChanged}
      onSend={step => (onSendStep ? onSendStep(step) : setMessageStep(step))}
      contact={client}
      onDone={onCompleteStep}
    />
  ) : null

  const cheerBanner = cheer ? <Text style={styles.cheerText}>{cheer}</Text> : null

  // ── Aucun accompagnement en cours (arrêté, clôturé ou jamais démarré) ─────────────────────
  if (!isActive) {
    const paid = PAID_PLANS.includes(plan)
    // DESIGN-B — sans accompagnement en cours : une simple pastille, jamais une grande carte vide.
    return (
      <View style={styles.wrap}>
        {paid ? (
          <TouchableOpacity
            style={styles.startPill}
            onPress={() => setStartOpen(true)}
            activeOpacity={0.8}
            accessibilityHint={t('care.empty_hint')}
          >
            <Text style={styles.startPillText}>🌱 {journey ? t('care.start_new_cta') : t('care.start_cta')}</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.lockedRow}>
            <Text style={[styles.metaText, { flex: 1 }]}>🌱 {t('care.eyebrow')} · {t('care.locked_hint')}</Text>
            <TouchableOpacity onPress={() => router.push('/(app)/settings-subscription' as any)} activeOpacity={0.7}>
              <Text style={styles.linkText}>{t('care.locked_cta')} ›</Text>
            </TouchableOpacity>
          </View>
        )}
        {startModal}
      </View>
    )
  }

  // ── Accompagnement en cours (ou toutes ses étapes faites, encore modifiables) ─────────────
  const channel = (next?.action_type ?? 'whatsapp') as CareChannel
  const channelLabel = channel === 'whatsapp' ? t(`next_action_types.${channel}`) : `${CARE_CHANNEL_ICON[channel] ?? '💬'} ${t(`next_action_types.${channel}`)}`
  const messageChannel = (messageStep?.action_type ?? 'whatsapp') as CareChannel
  const lastIndex = steps.length - 1

  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.eyebrow}>🌱 {journey!.label}</Text>
          <Text style={styles.progressText}>
            {next ? t('care.step_progress', { current: doneCount + 1, total: steps.length }) : `${doneCount}/${steps.length} ✓`}
          </Text>
        </View>
        <View style={styles.dotsRow}>
          {steps.map(s => (
            <TouchableOpacity
              key={s.id}
              style={[
                styles.dot,
                s.done && styles.dotDone,
                s.id === next?.id && styles.dotNext,
                !!s.cancelled_at && !s.done && styles.dotCancelled,
              ]}
              onPress={() => setOpenStepId(s.id)}
              hitSlop={{ top: 10, bottom: 10 }}
              activeOpacity={0.6}
              accessibilityLabel={s.title ?? ''}
            />
          ))}
        </View>
        {cheerBanner}

        {next && next.id === nextActionFollowupId ? (
          <TouchableOpacity onPress={() => setOpenStepId(next.id)} activeOpacity={0.7}>
            <Text style={styles.metaText}>↑ {t('care.is_next_action', { step: next.title ?? '' })}</Text>
          </TouchableOpacity>
        ) : next ? (
          <>
            <TouchableOpacity onPress={() => setOpenStepId(next.id)} activeOpacity={0.7}>
              <Text style={styles.nextText}>
                {t('care.next_step', { step: next.title ?? '', channel: channelLabel, date: fmt(next.due_date) })}
                <Text style={styles.chevron}>  ›</Text>
              </Text>
              {next.message_body ? <Text style={styles.messageText} numberOfLines={2}>« {next.message_body} »</Text> : null}
            </TouchableOpacity>

            <View style={styles.btnRow}>
              {next.message_body ? (
                <TouchableOpacity style={styles.primaryBtn} onPress={() => (onSendStep ? onSendStep(next) : setMessageStep(next))} activeOpacity={0.85}>
                  <ChannelLabel channel={channel} emoji={CARE_CHANNEL_ICON[channel] ?? '💬'} style={styles.primaryBtnText} center>{t('care.send')}</ChannelLabel>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={styles.outlineBtn} onPress={() => onCompleteStep(next)} activeOpacity={0.8}>
                <Text style={styles.outlineBtnText}>✓ {t('care.done')}</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <Text style={styles.nextText}>🎉 {t('care.finished')}</Text>
        )}

        <TouchableOpacity style={styles.toggleRow} onPress={() => { setExpanded(v => !v); setConfirmStop(false) }} activeOpacity={0.7}>
          <Text style={styles.linkText}>{expanded ? `${t('care.hide_path')} ▴` : `${t('care.show_path')} ▾`}</Text>
        </TouchableOpacity>

        {expanded ? (
          <View style={styles.stepsList}>
            <Text style={styles.metaText}>{t('care.started_on', { date: fmt(journey!.start_date) })} · {t('care.tap_hint')}</Text>
            <View>
              {steps.map((s, index) => {
                const skipped = !s.done && !!s.cancelled_at
                const awaiting = !s.done && !skipped && !!s.awaiting_reply_since
                const isNext = s.id === next?.id
                const status = s.done
                  ? t('care.status_done')
                  : skipped ? t('care.status_cancelled')
                  : awaiting ? t('care.status_awaiting')
                  : t('care.status_todo')
                const icon = s.done ? '✓' : skipped ? '⛔' : CARE_CHANNEL_ICON[(s.action_type ?? 'whatsapp') as CareChannel] ?? '💬'
                return (
                  <TouchableOpacity key={s.id} style={styles.stepRow} onPress={() => setOpenStepId(s.id)} activeOpacity={0.6}>
                    <View style={styles.rail}>
                      <View style={[styles.node, s.done && styles.nodeDone, isNext && styles.nodeNext, skipped && styles.nodeSkipped]}>
                        {!s.done && !skipped && (s.action_type ?? 'whatsapp') === 'whatsapp'
                          ? <ChannelIcon channel="whatsapp" emoji={null} size={14} />
                          : <Text style={[styles.nodeIcon, s.done && styles.nodeIconDone]}>{icon}</Text>}
                      </View>
                      {index < lastIndex ? <View style={[styles.connector, s.done ? styles.connectorDone : styles.connectorTodo]} /> : null}
                    </View>
                    <View style={styles.stepBody}>
                      <Text style={[styles.stepLabel, isNext && { color: colors.primary }, skipped && styles.stepLabelSkipped]} numberOfLines={1}>{s.title}</Text>
                      <Text style={styles.stepMeta}>{fmt(s.due_date)} · {status}</Text>
                    </View>
                    <Text style={styles.chevron}>›</Text>
                  </TouchableOpacity>
                )
              })}
            </View>
            {confirmStop ? (
              <View style={styles.confirmBox}>
                <Text style={styles.metaText}>{t('care.stop_confirm')}</Text>
                <View style={styles.btnRow}>
                  <TouchableOpacity style={styles.outlineBtn} onPress={() => setConfirmStop(false)} disabled={stopping} activeOpacity={0.8}>
                    <Text style={styles.outlineBtnText}>{t('care.cancel')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.dangerBtn} onPress={handleStop} disabled={stopping} activeOpacity={0.85}>
                    {stopping ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <Text style={styles.primaryBtnText}>{t('care.stop_confirm_cta')}</Text>}
                  </TouchableOpacity>
                </View>
              </View>
            ) : next ? (
              <TouchableOpacity onPress={() => setConfirmStop(true)} activeOpacity={0.7}>
                <Text style={styles.stopText}>{t('care.stop')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
      </View>

      {!next && PAID_PLANS.includes(plan) ? (
        <TouchableOpacity style={styles.startPill} onPress={() => setStartOpen(true)} activeOpacity={0.8}>
          <Text style={styles.startPillText}>🌱 {t('care.start_new_cta')}</Text>
        </TouchableOpacity>
      ) : null}

      {messageStep ? (
        <MessageModal
          visible
          onClose={() => setMessageStep(null)}
          client={client}
          advisorName={advisorName}
          initialTemplate={messageTemplate}
          editable
          title={messageStep.title ?? undefined}
          // Tous les canaux disponibles restent proposés, quel que soit le canal prévu pour l'étape
          // (celui-ci est seulement mis en avant).
          enableEmail
          // MSG-UI-1 — message imposé par l'étape, canal de l'étape en action principale, et
          // clôture de l'étape proposée juste après l'envoi.
          lockTemplate
          preferredChannel={messageChannel === 'call' ? undefined : messageChannel}
          doneAction={{ label: t('care.mark_done'), onPress: () => onCompleteStep(messageStep) }}
        />
      ) : null}
      {stepSheet}
      {startModal}
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { width: '100%', paddingHorizontal: 20, marginBottom: 14, gap: 6 },
    card: { backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 8 },
    startPill: { width: '100%', alignItems: 'center', paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, backgroundColor: colors.surface },
    startPillText: { fontSize: 13, fontFamily: fonts.semibold, color: colors.text },
    cheerText: { fontSize: 13, fontFamily: fonts.semibold, color: colors.success, backgroundColor: colors.bgDim, borderRadius: 10, paddingVertical: 6, paddingHorizontal: 10, overflow: 'hidden' },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    eyebrow: { fontSize: 12.5, fontFamily: fonts.bold, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4, flexShrink: 1 },
    progressText: { fontSize: 12, fontFamily: fonts.medium, color: colors.textSecondary },
    dotsRow: { flexDirection: 'row', gap: 6 },
    dot: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.bgDim },
    dotDone: { backgroundColor: colors.success },
    dotNext: { backgroundColor: colors.primary },
    dotCancelled: { backgroundColor: colors.border },
    nextText: { fontSize: 14, fontFamily: fonts.semibold, color: colors.text },
    messageText: { fontSize: 13, fontFamily: fonts.body, color: colors.textSecondary, lineHeight: 19 },
    metaText: { fontSize: 13, fontFamily: fonts.body, color: colors.textSecondary },
    btnRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    primaryBtn: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.primaryAction },
    primaryBtnText: { fontSize: 13.5, fontFamily: fonts.semibold, color: colors.onPrimary },
    outlineBtn: { alignSelf: 'flex-start', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    outlineBtnText: { fontSize: 13.5, fontFamily: fonts.semibold, color: colors.text },
    dangerBtn: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.danger },
    linkText: { fontSize: 13, fontFamily: fonts.semibold, color: colors.primary },
    lockedRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    stepsList: { gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, marginTop: 2 },
    toggleRow: { alignSelf: 'flex-start', paddingVertical: 2 },
    chevron: { fontSize: 15, fontFamily: fonts.semibold, color: colors.textTertiary },
    stepRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10, borderRadius: 10 },
    rail: { width: 28, alignItems: 'center' },
    node: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bgDim, borderWidth: 1.5, borderColor: colors.border },
    nodeDone: { backgroundColor: colors.success, borderColor: colors.success },
    nodeNext: { backgroundColor: colors.primaryLight, borderColor: colors.primary, borderWidth: 2 },
    nodeSkipped: { opacity: 0.6 },
    nodeIcon: { fontSize: 13, color: colors.text },
    nodeIconDone: { color: colors.onPrimary, fontFamily: fonts.bold },
    connector: { flex: 1, minHeight: 14, width: 0, borderLeftWidth: 2, marginVertical: 2 },
    connectorDone: { borderColor: colors.success, borderStyle: 'solid' },
    connectorTodo: { borderColor: colors.border, borderStyle: 'dashed' },
    stepBody: { flex: 1, paddingTop: 4, paddingBottom: 12, gap: 1 },
    stepLabel: { fontSize: 13.5, fontFamily: fonts.semibold, color: colors.text },
    stepLabelSkipped: { color: colors.textTertiary, textDecorationLine: 'line-through' },
    stepMeta: { fontSize: 12, fontFamily: fonts.body, color: colors.textSecondary },
    stopText: { fontSize: 12, fontFamily: fonts.medium, color: colors.danger, paddingVertical: 4, opacity: 0.85 },
    confirmBox: { gap: 8, backgroundColor: colors.surface, borderRadius: 12, padding: 10 },
    errorText: { fontSize: 12, fontFamily: fonts.medium, color: colors.danger },
  })
}
