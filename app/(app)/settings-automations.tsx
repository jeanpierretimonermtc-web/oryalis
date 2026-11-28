import { useMemo, useState } from 'react'
import { View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet, Switch } from 'react-native'
import { Stack } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { useAppConfig } from '@/features/settings/AppConfigProvider'
import { settingsScreenOptions } from '@/features/settings/SettingsBackButton'
import {
  AUTOMATION_RULES, TRIGGER_LABELS, TRIGGER_ICONS, TRIGGER_MODULE,
  renderRuleTitle, renderRuleDescription,
} from '@/features/automations/automationService'
import type { AutoTrigger, AutomationRule } from '@/features/automations/automationService'
import type { ModuleKey, NextActionType } from '@/shared/lib/types'
import { AdvisorGate } from '@/features/subscriptions/AdvisorGate'
import { AutomationChannelPicker } from '@/features/automations/AutomationChannelPicker'
import { TextArea } from '@/shared/components/ui/TextArea'

const TRIGGERS: AutoTrigger[] = ['first_order', 'order', 'appointment', 'no_contact']

function RuleRow({
  rule, delayDays, onChangeDelay, channel, onChangeChannel, message, onSaveMessage, colors, styles,
}: {
  rule: AutomationRule
  delayDays: number
  onChangeDelay: (days: number) => void
  channel: NextActionType
  onChangeChannel: (channel: NextActionType) => void
  message: string
  onSaveMessage: (message: string | null) => Promise<boolean>
  colors: ThemeColors
  styles: ReturnType<typeof makeStyles>
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft]     = useState(String(delayDays))
  const [editingMessage, setEditingMessage] = useState(false)
  const [messageDraft, setMessageDraft]     = useState(message)
  const [savingMessage, setSavingMessage]   = useState(false)
  const [messageError, setMessageError]     = useState(false)
  const isCall = channel === 'call'

  async function saveMessage(value: string | null) {
    setSavingMessage(true)
    setMessageError(false)
    const ok = await onSaveMessage(value)
    setSavingMessage(false)
    if (ok) setEditingMessage(false)
    else setMessageError(true)
  }

  function commit() {
    const parsed = parseInt(draft, 10)
    if (!isNaN(parsed) && parsed >= 0 && parsed !== delayDays) onChangeDelay(parsed)
    else setDraft(String(delayDays))
    setEditing(false)
  }

  return (
    <View style={styles.ruleRow}>
      {editing ? (
        <View style={[styles.delayBadge, styles.delayBadgeEditing, { borderColor: colors.primary }]}>
          <Text style={[styles.delayText, { color: colors.primary }]}>J+</Text>
          <TextInput
            style={[styles.delayInput, { color: colors.primary }]}
            value={draft}
            onChangeText={setDraft}
            keyboardType="number-pad"
            autoFocus
            onBlur={commit}
            onSubmitEditing={commit}
            selectTextOnFocus
            maxLength={3}
          />
        </View>
      ) : (
        <TouchableOpacity
          style={[styles.delayBadge, { backgroundColor: colors.primaryLight }]}
          onPress={() => { setDraft(String(delayDays)); setEditing(true) }}
          activeOpacity={0.7}
        >
          <Text style={[styles.delayText, { color: colors.primary }]}>
            {delayDays === 0 ? t('settings.automation_immediate') : `J+${delayDays}`}
          </Text>
        </TouchableOpacity>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.ruleTitle} numberOfLines={2}>{renderRuleTitle(rule, '[prénom]', delayDays)}</Text>
        <Text style={styles.ruleDesc}>{renderRuleDescription(rule, delayDays)}</Text>
        <View style={styles.channelRow}>
          <AutomationChannelPicker value={channel} onChange={onChangeChannel} />
        </View>
        {editingMessage ? (
          <View style={styles.messageEditor}>
            <TextArea
              label={isCall ? t('settings.automation_call_points') : t('settings.automation_message')}
              value={messageDraft}
              onChangeText={setMessageDraft}
              minHeight={80}
            />
            <Text style={styles.ruleDesc}>{t('settings.automation_message_vars')}</Text>
            <View style={styles.messageActions}>
              <TouchableOpacity style={styles.messageSave} onPress={() => saveMessage(messageDraft.trim() || null)} disabled={savingMessage} activeOpacity={0.8}>
                <Text style={styles.messageSaveText}>{t('common.save')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => { setMessageDraft(message); setEditingMessage(false); setMessageError(false) }} disabled={savingMessage} activeOpacity={0.7}>
                <Text style={styles.messageLink}>{t('common.cancel')}</Text>
              </TouchableOpacity>
              {message !== rule.message ? (
                <TouchableOpacity onPress={() => saveMessage(null)} disabled={savingMessage} activeOpacity={0.7}>
                  <Text style={styles.messageLink}>{t('settings.automation_message_reset')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {messageError ? <Text style={styles.messageError}>{t('common.error')}</Text> : null}
          </View>
        ) : (
          <TouchableOpacity style={styles.messagePreview} onPress={() => { setMessageDraft(message); setEditingMessage(true) }} activeOpacity={0.7}>
            <Text style={styles.messagePreviewText} numberOfLines={2}>
              {isCall ? `📝 ${t('settings.automation_call_points')} : ` : ''}« {message} »
            </Text>
            <Text style={styles.messageLink}>✏️ {t('settings.automation_message_edit')}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  )
}

function TriggerSection({
  trigger, rules, enabled, onToggle, getDelay, onChangeDelay, getChannel, onChangeChannel, getMessage, onSaveMessage, colors, styles,
}: {
  trigger:   AutoTrigger
  rules:     AutomationRule[]
  enabled:   boolean
  onToggle:  () => void
  getDelay:  (rule: AutomationRule) => number
  onChangeDelay: (rule: AutomationRule, days: number) => void
  getChannel: (rule: AutomationRule) => NextActionType
  onChangeChannel: (rule: AutomationRule, channel: NextActionType) => void
  getMessage: (rule: AutomationRule) => string
  onSaveMessage: (rule: AutomationRule, message: string | null) => Promise<boolean>
  colors:    ThemeColors
  styles:    ReturnType<typeof makeStyles>
}) {
  return (
    <View style={[styles.section, !enabled && styles.sectionDisabled]}>
      {/* Section header */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionEmoji}>{TRIGGER_ICONS[trigger]}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>{TRIGGER_LABELS[trigger]}</Text>
          <Text style={styles.sectionSub}>{rules.length} relance{rules.length > 1 ? 's' : ''} automatique{rules.length > 1 ? 's' : ''}</Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={onToggle}
          trackColor={{ true: colors.primary }}
          thumbColor="#fff"
        />
      </View>

      {/* Rules */}
      {enabled && (
        <View style={styles.rulesList}>
          {rules.map((rule, i) => (
            <View key={rule.id}>
              {i > 0 && <View style={styles.ruleSep} />}
              <RuleRow
                rule={rule}
                delayDays={getDelay(rule)}
                onChangeDelay={(days) => onChangeDelay(rule, days)}
                channel={getChannel(rule)}
                onChangeChannel={(channel) => onChangeChannel(rule, channel)}
                message={getMessage(rule)}
                onSaveMessage={(message) => onSaveMessage(rule, message)}
                colors={colors}
                styles={styles}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  )
}

export default function SettingsAutomationsScreen() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const { isModuleActive, toggleModule, getAutomationDelay, setAutomationDelay, getAutomationChannel, setAutomationChannel, getAutomationMessage, setAutomationMessage } = useAppConfig()

  return (
    <>
      <Stack.Screen options={settingsScreenOptions(t('settings.section_automations'))} />
      <AdvisorGate feature={t('subscription.features.automations')}>
      <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>

        {/* Info banner */}
        <View style={styles.infoBanner}>
          <Text style={styles.infoEmoji}>⚡</Text>
          <Text style={styles.infoText}>
            Les relances automatiques sont créées dans votre liste Relances dès qu'un événement se produit (nouveau client, commande, RDV terminé).{' '}
            {t('settings.automation_edit_hint')}
          </Text>
        </View>

        {TRIGGERS.map(trigger => {
          const rules   = AUTOMATION_RULES.filter(r => r.trigger === trigger)
          const modKey  = TRIGGER_MODULE[trigger] as ModuleKey
          const enabled = isModuleActive(modKey)
          return (
            <TriggerSection
              key={trigger}
              trigger={trigger}
              rules={rules}
              enabled={enabled}
              onToggle={() => toggleModule(modKey, !enabled)}
              getDelay={(rule) => getAutomationDelay(rule.id, rule.delayDays)}
              onChangeDelay={(rule, days) => setAutomationDelay(rule.id, days)}
              getChannel={(rule) => getAutomationChannel(rule.id, rule.actionType)}
              onChangeChannel={(rule, channel) => setAutomationChannel(rule.id, channel)}
              getMessage={(rule) => getAutomationMessage(rule.id, rule.message)}
              onSaveMessage={(rule, message) => setAutomationMessage(rule.id, message)}
              colors={colors}
              styles={styles}
            />
          )
        })}

        {/* Legend */}
        <View style={styles.legend}>
          <Text style={styles.legendTitle}>{t('settings.automation_legend_title')}</Text>
          <View style={styles.legendRow}>
            <View style={styles.legendChip}><Text style={styles.legendChipText}>{'{prénom}'}</Text></View>
            <Text style={styles.legendDesc}>{t('settings.automation_legend_desc')}</Text>
          </View>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
      </AdvisorGate>
    </>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content:   { padding: 16, gap: 14, maxWidth: 720, alignSelf: 'center', width: '100%' },

  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: colors.primaryLight,
    borderRadius: 14,
    padding: 14,
  },
  infoEmoji: { fontSize: 20 },
  infoText:  { flex: 1, fontSize: 13, fontFamily: fonts.body, color: colors.primary, lineHeight: 19 },

  section: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 8, color: 'rgba(0, 0, 0, 0.04)' }],
    elevation: 2,
  },
  sectionDisabled: { opacity: 0.6 },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderBottomWidth: 0,
  },
  sectionEmoji: { fontSize: 24 },
  sectionTitle: { fontSize: 15, fontFamily: fonts.bold, color: colors.text },
  sectionSub:   { fontSize: 12, fontFamily: fonts.body, color: colors.textSecondary, marginTop: 1 },

  rulesList: { borderTopWidth: 1, borderTopColor: colors.border },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  ruleSep:    { height: 1, backgroundColor: colors.border, marginHorizontal: 16 },
  delayBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, alignSelf: 'flex-start', flexShrink: 0, minWidth: 52, alignItems: 'center' },
  delayBadgeEditing: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, backgroundColor: 'transparent' },
  delayText:  { fontSize: 11, fontFamily: fonts.bold },
  delayInput: { fontSize: 11, fontFamily: fonts.bold, padding: 0, minWidth: 20 },
  ruleTitle:  { fontSize: 13, fontFamily: fonts.semibold, color: colors.text, lineHeight: 18 },
  ruleDesc:   { fontSize: 11, fontFamily: fonts.body, color: colors.textSecondary, marginTop: 1 },
  channelRow: { marginTop: 6 },
  messagePreview: { marginTop: 6, gap: 2, padding: 8, borderRadius: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  messagePreviewText: { fontSize: 12, fontFamily: fonts.body, color: colors.text, fontStyle: 'italic', lineHeight: 17 },
  messageEditor: { marginTop: 8, gap: 6 },
  messageActions: { flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' },
  messageSave: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10, backgroundColor: colors.primaryAction },
  messageSaveText: { fontSize: 12.5, fontFamily: fonts.semibold, color: colors.onPrimary },
  messageLink: { fontSize: 12, fontFamily: fonts.semibold, color: colors.primary },
  messageError: { fontSize: 12, fontFamily: fonts.medium, color: colors.danger },

  legend: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  legendTitle: { fontSize: 11, fontFamily: fonts.bold, color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.6 },
  legendRow:   { flexDirection: 'row', alignItems: 'center', gap: 10 },
  legendChip:  { backgroundColor: colors.bgDim, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  legendChipText: { fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.textSecondary },
  legendDesc:  { fontSize: 13, fontFamily: fonts.body, color: colors.textSecondary },
  })
}
