import { useEffect, useMemo, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView, ActivityIndicator, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { TextArea } from '@/shared/components/ui/TextArea'
import { CalendarPickerModal } from '@/shared/components/ui/CalendarPickerModal'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { formatDate } from '@/shared/lib/dateFormat'
import type { Followup, Interaction } from '@/shared/lib/types'
import { getInteractionBySourceFollowup, updateInteraction } from '@/features/interactions/interactionService'
import { CARE_CHANNELS, CARE_CHANNEL_ICON } from './careTemplates'
import type { CareChannel } from './careTemplates'
import { reactivateCareStep, reopenCareStep, skipCareStep, updateCareStep } from './careJourneyService'

function localDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Décalage à partir de l'échéance, ou d'aujourd'hui si l'étape est déjà en retard.
function shiftedDate(dueDate: string, days: number): string {
  const today = localDate(new Date())
  const base = dueDate.slice(0, 10) < today ? today : dueDate.slice(0, 10)
  const d = new Date(`${base}T12:00:00`)
  d.setDate(d.getDate() + days)
  return localDate(d)
}

interface Props {
  step: Followup
  // Ordre de l'étape dans le parcours (1-based) et nombre total, pour l'en-tête.
  position: number
  total: number
  onClose: () => void
  onChanged: () => void
  onSend: (step: Followup) => void
  onDone: (step: Followup) => void
}

export function CareStepSheet({ step, position, total, onClose, onChanged, onSend, onDone }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'fr' ? 'fr-FR' : 'en-US'
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const { height: screenH } = useWindowDimensions()

  const fmt = (d: string) => formatDate(`${d.slice(0, 10)}T12:00:00`, locale)
  const channel = (step.action_type ?? 'whatsapp') as CareChannel
  const isDone = step.done
  const isSkipped = !step.done && !!step.cancelled_at
  const isTodo = !isDone && !isSkipped
  const isAwaiting = isTodo && !!step.awaiting_reply_since

  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [message, setMessage] = useState(step.message_body ?? '')
  const [exchange, setExchange] = useState<Interaction | null>(null)
  const [exchangeLoading, setExchangeLoading] = useState(false)
  const [note, setNote] = useState('')
  const [noteSaved, setNoteSaved] = useState(false)
  const [confirmReopen, setConfirmReopen] = useState(false)

  useEffect(() => { setMessage(step.message_body ?? '') }, [step.id, step.message_body])

  useEffect(() => {
    if (!isDone && !isAwaiting) { setExchange(null); return }
    let alive = true
    setExchangeLoading(true)
    getInteractionBySourceFollowup(step.id)
      .then(found => {
        if (!alive) return
        setExchange(found)
        setNote(found?.notes_brutes ?? '')
      })
      .catch(e => console.error('[care.stepExchange]', e))
      .finally(() => { if (alive) setExchangeLoading(false) })
    return () => { alive = false }
  }, [step.id, isDone, isAwaiting])

  async function run(action: () => Promise<void>, closeAfter = false) {
    setBusy(true)
    setErrorMsg('')
    try {
      await action()
      onChanged()
      if (closeAfter) onClose()
    } catch (e) {
      console.error('[care.step]', e)
      setErrorMsg(t('care.error'))
    } finally {
      setBusy(false)
    }
  }

  const messageChanged = message.trim() !== (step.message_body ?? '').trim()
  const noteChanged = note.trim() !== (exchange?.notes_brutes ?? '').trim()

  const statusLine = isDone
    ? `✅ ${t('care.step_done_on', { date: fmt(step.updated_at ?? step.due_date) })}`
    : isSkipped
      ? `⛔ ${t('care.step_skipped')}`
      : isAwaiting
        ? `⏳ ${t('care.step_awaiting', { date: fmt(step.awaiting_reply_since!) })}`
        : `📅 ${t('care.step_planned', { date: fmt(step.due_date) })}`

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onClose() }}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <Text style={styles.stepCount}>{t('care.step_progress', { current: position, total })}</Text>
            <TouchableOpacity onPress={onClose} disabled={busy} hitSlop={10} accessibilityLabel={t('common.close')}>
              <Text style={styles.closeText}>✕</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.title}>{isDone ? '✅' : isSkipped ? '⛔' : CARE_CHANNEL_ICON[channel]} {step.title}</Text>
          <Text style={styles.status}>{statusLine}</Text>

          <ScrollView style={{ maxHeight: screenH * 0.62 }} contentContainerStyle={{ gap: 14 }} showsVerticalScrollIndicator={false}>
            {isTodo ? (
              <>
                {!isAwaiting ? (
                  <View style={styles.btnRow}>
                    {step.message_body ? (
                      <TouchableOpacity style={styles.primaryBtn} onPress={() => { onClose(); onSend(step) }} disabled={busy} activeOpacity={0.85}>
                        <Text style={styles.primaryBtnText}>{CARE_CHANNEL_ICON[channel]} {t('care.send')}</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity style={styles.outlineBtn} onPress={() => { onClose(); onDone(step) }} disabled={busy} activeOpacity={0.8}>
                      <Text style={styles.outlineBtnText}>✓ {t('care.done')}</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>🗓️ {t('care.step_move')}</Text>
                  <View style={styles.chipRow}>
                    {[3, 7].map(days => (
                      <TouchableOpacity
                        key={days}
                        style={styles.chip}
                        onPress={() => run(() => updateCareStep(step.id, { due_date: shiftedDate(step.due_date, days) }))}
                        disabled={busy}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.chipText}>{days === 7 ? t('care.step_move_week') : t('care.step_move_days', { count: days })}</Text>
                      </TouchableOpacity>
                    ))}
                    <TouchableOpacity style={styles.chip} onPress={() => setCalendarOpen(true)} disabled={busy} activeOpacity={0.75}>
                      <Text style={styles.chipText}>📅 {t('care.step_move_pick')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {!isAwaiting ? (
                  <>
                    <View style={styles.section}>
                      <Text style={styles.sectionLabel}>{t('care.step_channel')}</Text>
                      <View style={styles.chipRow}>
                        {CARE_CHANNELS.map(c => (
                          <TouchableOpacity
                            key={c}
                            style={[styles.chip, c === channel && styles.chipActive]}
                            onPress={() => { if (c !== channel) run(() => updateCareStep(step.id, { action_type: c })) }}
                            disabled={busy}
                            activeOpacity={0.75}
                            accessibilityState={{ selected: c === channel }}
                          >
                            <Text style={[styles.chipText, c === channel && styles.chipTextActive]}>{CARE_CHANNEL_ICON[c]} {t(`next_action_types.${c}`)}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>

                    <View style={styles.section}>
                      <TextArea label={t('care.message_label')} value={message} onChangeText={setMessage} minHeight={80} />
                      {messageChanged ? (
                        <TouchableOpacity
                          style={[styles.outlineBtn, { alignSelf: 'flex-start' }]}
                          onPress={() => run(() => updateCareStep(step.id, { message_body: message.trim() || null }))}
                          disabled={busy}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.outlineBtnText}>{t('care.step_save_message')}</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </>
                ) : null}
              </>
            ) : null}

            {isDone || isAwaiting ? (
              <View style={styles.exchangeBox}>
                <Text style={styles.sectionLabel}>💬 {t('care.step_exchange')}</Text>
                {exchangeLoading ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : exchange ? (
                  <>
                    <Text style={styles.exchangeMeta}>
                      {t(`interaction_types.${exchange.interaction_type}`)}
                      {exchange.completed_at ? ` · ${formatDate(exchange.completed_at, locale)}` : ''}
                      {exchange.completion_result ? ` · ${t(`interaction_outcomes.${exchange.completion_result}`)}` : ''}
                    </Text>
                    {exchange.summary ? <Text style={styles.exchangeText} numberOfLines={4}>« {exchange.summary} »</Text> : null}
                    <TextArea
                      label={t('care.step_note')}
                      value={note}
                      onChangeText={v => { setNote(v); setNoteSaved(false) }}
                      minHeight={60}
                    />
                    <View style={styles.btnRow}>
                      {noteChanged ? (
                        <TouchableOpacity
                          style={styles.outlineBtn}
                          onPress={() => run(async () => {
                            const updated = await updateInteraction(exchange.id, { notes_brutes: note.trim() || null })
                            setExchange(updated)
                            setNoteSaved(true)
                          })}
                          disabled={busy}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.outlineBtnText}>{t('common.save')}</Text>
                        </TouchableOpacity>
                      ) : null}
                      {noteSaved ? <Text style={styles.savedText}>✓ {t('care.step_saved')}</Text> : null}
                    </View>
                  </>
                ) : (
                  <Text style={styles.exchangeMeta}>{t('care.step_no_exchange')}</Text>
                )}
              </View>
            ) : null}

            {isDone || isAwaiting ? (
              confirmReopen ? (
                <View style={styles.confirmBox}>
                  <Text style={styles.confirmText}>{exchange ? t('care.step_reopen_question') : t('care.step_reopen_confirm')}</Text>
                  <TouchableOpacity style={styles.primaryBtn} onPress={() => run(() => reopenCareStep(step.id, 'keep'), true)} disabled={busy} activeOpacity={0.85}>
                    {busy ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <Text style={styles.primaryBtnText}>{exchange ? t('care.step_reopen_keep') : t('care.step_reopen')}</Text>}
                  </TouchableOpacity>
                  {exchange ? (
                    <TouchableOpacity style={styles.dangerOutlineBtn} onPress={() => run(() => reopenCareStep(step.id, 'delete'), true)} disabled={busy} activeOpacity={0.85}>
                      <Text style={styles.dangerText}>{t('care.step_reopen_delete')}</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity onPress={() => setConfirmReopen(false)} disabled={busy} activeOpacity={0.7}>
                    <Text style={styles.linkMuted}>{t('care.cancel')}</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity style={styles.outlineBtn} onPress={() => setConfirmReopen(true)} disabled={busy || exchangeLoading} activeOpacity={0.8}>
                  <Text style={styles.outlineBtnText}>↩ {t('care.step_reopen')}</Text>
                </TouchableOpacity>
              )
            ) : null}

            {isSkipped ? (
              <TouchableOpacity style={styles.primaryBtn} onPress={() => run(() => reactivateCareStep(step.id))} disabled={busy} activeOpacity={0.85}>
                <Text style={styles.primaryBtnText}>↩ {t('care.step_reactivate')}</Text>
              </TouchableOpacity>
            ) : null}

            {isTodo && !isAwaiting ? (
              <TouchableOpacity onPress={() => run(() => skipCareStep(step.id), true)} disabled={busy} activeOpacity={0.7}>
                <Text style={styles.linkMuted}>⛔ {t('care.step_skip')}</Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>

          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
        </View>
      </View>

      <CalendarPickerModal
        visible={calendarOpen}
        value={step.due_date.slice(0, 10)}
        locale={locale}
        onClose={() => setCalendarOpen(false)}
        onConfirm={d => { setCalendarOpen(false); run(() => updateCareStep(step.id, { due_date: d })) }}
      />
    </Modal>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: 16 },
    sheet: { width: '100%', maxWidth: 440, backgroundColor: colors.card, borderRadius: 18, padding: 20, gap: 10 },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    stepCount: { fontSize: 12, fontFamily: fonts.semibold, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4 },
    closeText: { fontSize: 16, fontFamily: fonts.semibold, color: colors.textSecondary },
    title: { fontSize: 17, fontFamily: fonts.bold, color: colors.text },
    status: { fontSize: 13, fontFamily: fonts.medium, color: colors.textSecondary, marginBottom: 4 },
    section: { gap: 8 },
    sectionLabel: { fontSize: 13, fontFamily: fonts.semibold, color: colors.text },
    btnRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    chipRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    chip: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    chipActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
    chipText: { fontSize: 13, fontFamily: fonts.medium, color: colors.text },
    chipTextActive: { color: colors.primary, fontFamily: fonts.semibold },
    primaryBtn: { alignItems: 'center', justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.primaryAction },
    primaryBtnText: { fontSize: 14, fontFamily: fonts.semibold, color: colors.onPrimary },
    outlineBtn: { alignItems: 'center', justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    outlineBtnText: { fontSize: 14, fontFamily: fonts.semibold, color: colors.text },
    dangerOutlineBtn: { alignItems: 'center', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.danger },
    dangerText: { fontSize: 14, fontFamily: fonts.semibold, color: colors.danger },
    exchangeBox: { gap: 8, backgroundColor: colors.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border },
    exchangeMeta: { fontSize: 12.5, fontFamily: fonts.medium, color: colors.textSecondary },
    exchangeText: { fontSize: 13, fontFamily: fonts.body, color: colors.text, lineHeight: 19 },
    savedText: { fontSize: 12.5, fontFamily: fonts.medium, color: colors.success },
    confirmBox: { gap: 8, backgroundColor: colors.surface, borderRadius: 12, padding: 12 },
    confirmText: { fontSize: 13, fontFamily: fonts.body, color: colors.text, lineHeight: 19 },
    linkMuted: { fontSize: 13, fontFamily: fonts.semibold, color: colors.textSecondary, textAlign: 'center', paddingVertical: 6 },
    errorText: { fontSize: 13, fontFamily: fonts.medium, color: colors.danger },
  })
}
