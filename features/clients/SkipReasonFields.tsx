import { useMemo } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'

export const SKIP_REASONS = ['pause', 'payment', 'stock', 'stop', 'other'] as const
export type SkipReason = typeof SKIP_REASONS[number]

const REASON_EMOJI: Record<SkipReason, string> = { pause: '⏸️', payment: '💳', stock: '📦', stop: '🛑', other: '💬' }

// Texte enregistré sur l'échéance (champ notes) : raison choisie, puis précision éventuelle.
export function skipReasonText(t: TFunction, reason: SkipReason | null, detail: string): string | null {
  const extra = detail.trim()
  if (!reason) return extra || null
  if (reason === 'other') return extra || t('recurring_program.skip_reasons.other')
  const label = t(`recurring_program.skip_reasons.${reason}`)
  return extra ? `${label} — ${extra}` : label
}

export function SkipReasonFields({ reason, detail, onReasonChange, onDetailChange }: {
  reason: SkipReason | null
  detail: string
  onReasonChange: (reason: SkipReason | null) => void
  onDetailChange: (detail: string) => void
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('recurring_program.skip_reason_title')}</Text>
      <View style={styles.chips}>
        {SKIP_REASONS.map(r => {
          const active = reason === r
          return (
            <TouchableOpacity key={r} style={[styles.chip, active && styles.chipActive]} onPress={() => onReasonChange(active ? null : r)} activeOpacity={0.75} accessibilityState={{ selected: active }}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{REASON_EMOJI[r]} {t(`recurring_program.skip_reasons.${r}`)}</Text>
            </TouchableOpacity>
          )
        })}
      </View>
      <TextInput
        style={styles.input}
        value={detail}
        onChangeText={onDetailChange}
        placeholder={t('recurring_program.skip_reason_detail_placeholder')}
        placeholderTextColor={colors.textTertiary}
      />
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: 8 },
    title: { fontSize: 13, fontFamily: fonts.semibold, color: colors.text },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    chipActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
    chipText: { fontSize: 12.5, fontFamily: fonts.medium, color: colors.textSecondary },
    chipTextActive: { color: colors.primary, fontFamily: fonts.semibold },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, fontFamily: fonts.body, color: colors.text, backgroundColor: colors.card },
  })
}
