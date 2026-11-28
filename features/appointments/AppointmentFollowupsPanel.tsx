import { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { formatDate } from '@/shared/lib/dateFormat'
import { DateInput } from '@/shared/components/ui/DateInput'
import { LineIcon } from '@/shared/components/ui/LineIcon'
import type { Client, Followup, NextActionType } from '@/shared/lib/types'
import { AutomationChannelPicker, AUTOMATION_CHANNEL_ICON } from '@/features/automations/AutomationChannelPicker'
import type { AutomationChannel } from '@/features/automations/AutomationChannelPicker'
import { createFollowup, getFollowupsByAppointment, updateFollowup } from '@/features/followups/followupService'
import { FollowupActionFlow, followupActionKind, followupActionLabel } from '@/features/followups/FollowupActionFlow'

type FlowClient = Pick<Client, 'first_name' | 'full_name' | 'next_lrp_date' | 'phone' | 'email'> & Partial<Pick<Client, 'timezone'>>

function localDateIn(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function ChannelIcon({ type, color }: { type: NextActionType | null; color: string }) {
  if (type === 'whatsapp') return <LineIcon name="whatsapp" size={14} color={color} />
  const icon = type && type in AUTOMATION_CHANNEL_ICON ? AUTOMATION_CHANNEL_ICON[type as AutomationChannel] : type === 'rdv' ? '📅' : '🔔'
  return <Text style={{ fontSize: 13 }}>{icon}</Text>
}

// Relances créées par (ou pour) ce RDV, sur la page d'un RDV terminé : à faire, modifier,
// en ajouter. Toutes les relances portant appointment_id = ce RDV.
export function AppointmentFollowupsPanel({ appointmentId, clientId, client, userId, advisorName, onCountChange }: {
  appointmentId: string
  clientId: string
  client: FlowClient | null
  userId: string
  advisorName: string
  onCountChange?: (openCount: number) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'fr' ? 'fr-FR' : 'en-US'
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])

  const [followups, setFollowups] = useState<Followup[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [acting, setActing] = useState<Followup | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ title: string; date: string; channel: NextActionType }>({ title: '', date: '', channel: 'whatsapp' })
  const [saving, setSaving] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newDays, setNewDays] = useState('7')
  const [newChannel, setNewChannel] = useState<NextActionType>('whatsapp')

  const load = useCallback(async () => {
    try {
      const rows = (await getFollowupsByAppointment(appointmentId)).filter(f => !f.cancelled_at)
      setFollowups(rows)
      onCountChange?.(rows.filter(f => !f.done).length)
    } catch (e) {
      console.error('[appointmentFollowups.load]', e)
      setErrorMsg(t('common.error'))
    } finally {
      setLoading(false)
    }
  }, [appointmentId, onCountChange, t])

  useEffect(() => { load() }, [load])

  function startEdit(f: Followup) {
    setEditingId(f.id)
    setDraft({ title: f.title ?? '', date: f.due_date.slice(0, 10), channel: f.action_type ?? 'whatsapp' })
  }

  async function saveEdit(id: string) {
    if (!draft.title.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) return
    setSaving(true)
    setErrorMsg('')
    try {
      await updateFollowup(id, { title: draft.title.trim(), due_date: draft.date, action_type: draft.channel })
      setEditingId(null)
      await load()
    } catch (e) {
      console.error('[appointmentFollowups.edit]', e)
      setErrorMsg(t('common.error'))
    } finally {
      setSaving(false)
    }
  }

  async function addFollowup() {
    const title = newTitle.trim()
    if (!title) return
    setSaving(true)
    setErrorMsg('')
    try {
      await createFollowup(userId, {
        client_id: clientId,
        title,
        content: null,
        due_date: localDateIn(Math.max(0, parseInt(newDays, 10) || 0)),
        done: false,
        action_type: newChannel,
        appointment_id: appointmentId,
      })
      setNewTitle('')
      setNewDays('7')
      setAdding(false)
      await load()
    } catch (e) {
      console.error('[appointmentFollowups.add]', e)
      setErrorMsg(t('common.error'))
    } finally {
      setSaving(false)
    }
  }

  const today = localDateIn(0)

  return (
    <View style={styles.wrap}>
      <Text style={styles.groupTitle}>🔔 {t('appointments.closed_followups_title')}</Text>
      {loading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
      {!loading && followups.length === 0 ? <Text style={styles.empty}>{t('appointments.closed_followups_empty')}</Text> : null}

      {followups.map(f => {
        if (editingId === f.id) {
          return (
            <View key={f.id} style={styles.editBox}>
              <TextInput
                style={styles.input}
                value={draft.title}
                onChangeText={v => setDraft(d => ({ ...d, title: v }))}
                placeholder={t('appointments.outcome_personal_followup_title_placeholder')}
                placeholderTextColor={colors.textTertiary}
              />
              <AutomationChannelPicker value={draft.channel} onChange={c => setDraft(d => ({ ...d, channel: c }))} />
              <DateInput value={draft.date} onChangeValue={v => setDraft(d => ({ ...d, date: v }))} />
              <View style={styles.actions}>
                <TouchableOpacity onPress={() => setEditingId(null)} disabled={saving} activeOpacity={0.7}>
                  <Text style={styles.link}>{t('common.cancel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.saveBtn} onPress={() => saveEdit(f.id)} disabled={saving} activeOpacity={0.8}>
                  <Text style={styles.saveBtnText}>{t('common.save')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )
        }
        const overdue = !f.done && f.due_date.slice(0, 10) < today
        const isToday = !f.done && f.due_date.slice(0, 10) === today
        const dateColor = f.done ? colors.textTertiary : overdue ? colors.danger : isToday ? colors.warning : colors.primary
        const kind = followupActionKind(f)
        return (
          <View key={f.id} style={styles.row}>
            <ChannelIcon type={f.action_type} color={colors.text} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, f.done && styles.titleDone]} numberOfLines={2}>{f.title}</Text>
              <Text style={[styles.meta, { color: dateColor }]}>
                {f.done ? `✓ ${t('appointments.closed_followup_done')}` : formatDate(`${f.due_date.slice(0, 10)}T12:00:00`, locale, { day: '2-digit', month: 'short' })}
                {f.awaiting_reply_since && !f.done ? ` · ${t('care.status_awaiting')}` : ''}
              </Text>
            </View>
            {!f.done && kind ? (
              <TouchableOpacity style={styles.actBtn} onPress={() => setActing(f)} activeOpacity={0.8}>
                <Text style={styles.actBtnText} numberOfLines={1}>{followupActionLabel(f, t)}</Text>
              </TouchableOpacity>
            ) : null}
            {!f.done ? (
              <TouchableOpacity onPress={() => startEdit(f)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={t('appointments.task_edit')}>
                <Text style={{ fontSize: 13 }}>✏️</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )
      })}

      {adding ? (
        <View style={styles.editBox}>
          <TextInput
            style={styles.input}
            value={newTitle}
            onChangeText={setNewTitle}
            placeholder={t('appointments.outcome_personal_followup_title_placeholder')}
            placeholderTextColor={colors.textTertiary}
            autoFocus
          />
          <AutomationChannelPicker value={newChannel} onChange={setNewChannel} />
          <View style={styles.actions}>
            <Text style={styles.meta}>J+</Text>
            <TextInput
              style={[styles.input, styles.daysInput]}
              value={newDays}
              onChangeText={v => setNewDays(v.replace(/\D/g, '').slice(0, 3))}
              keyboardType="number-pad"
            />
            <View style={{ flex: 1 }} />
            <TouchableOpacity onPress={() => { setAdding(false); setNewTitle('') }} disabled={saving} activeOpacity={0.7}>
              <Text style={styles.link}>{t('common.cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.saveBtn, !newTitle.trim() && { opacity: 0.5 }]} onPress={addFollowup} disabled={saving || !newTitle.trim()} activeOpacity={0.8}>
              <Text style={styles.saveBtnText}>{t('appointments.closure_free_product_add')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity onPress={() => setAdding(true)} style={styles.addLink} activeOpacity={0.7}>
          <Text style={styles.link}>＋ {t('appointments.followups_add_one')}</Text>
        </TouchableOpacity>
      )}
      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {acting ? (
        <FollowupActionFlow
          followup={acting}
          client={client}
          userId={userId}
          advisorName={advisorName}
          onClose={() => setActing(null)}
          onSaved={() => { setActing(null); load() }}
        />
      ) : null}
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: 6 },
    groupTitle: { fontSize: 13, fontFamily: fonts.bold, color: colors.text, marginBottom: 2 },
    empty: { fontSize: 12.5, fontFamily: fonts.body, color: colors.textSecondary },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
    title: { fontSize: 13.5, fontFamily: fonts.semibold, color: colors.text },
    titleDone: { color: colors.textTertiary, textDecorationLine: 'line-through' },
    meta: { fontSize: 12, fontFamily: fonts.medium, color: colors.textSecondary, marginTop: 1 },
    actBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: colors.primaryAction, maxWidth: 170 },
    actBtnText: { fontSize: 12, fontFamily: fonts.semibold, color: colors.onPrimary },
    editBox: { gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
    input: { fontSize: 14, fontFamily: fonts.body, color: colors.text, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
    daysInput: { width: 60, textAlign: 'center' },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'flex-end' },
    link: { fontSize: 13, fontFamily: fonts.semibold, color: colors.primary },
    saveBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.primaryAction },
    saveBtnText: { fontSize: 13, fontFamily: fonts.semibold, color: colors.onPrimary },
    addLink: { alignSelf: 'flex-start', paddingVertical: 6 },
    error: { fontSize: 12, fontFamily: fonts.medium, color: colors.danger },
  })
}
