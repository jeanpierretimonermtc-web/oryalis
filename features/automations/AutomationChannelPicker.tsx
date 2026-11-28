import { useMemo } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import type { NextActionType } from '@/shared/lib/types'
import { LineIcon } from '@/shared/components/ui/LineIcon'

export type AutomationChannel = Extract<NextActionType, 'whatsapp' | 'sms' | 'email' | 'call'>

export const AUTOMATION_CHANNELS: AutomationChannel[] = ['whatsapp', 'sms', 'email', 'call']

export const AUTOMATION_CHANNEL_ICON: Record<AutomationChannel, string> = {
  whatsapp: '💬',
  sms:      '📱',
  email:    '✉️',
  call:     '📞',
}

// Choix compact du canal d'une relance automatique : quatre petites pastilles icône + nom court.
export function AutomationChannelPicker({ value, onChange, compact = false }: {
  value: NextActionType
  onChange: (channel: AutomationChannel) => void
  compact?: boolean
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])

  return (
    <View style={styles.row} accessibilityRole="radiogroup">
      {AUTOMATION_CHANNELS.map(channel => {
        const active = value === channel
        return (
          <TouchableOpacity
            key={channel}
            onPress={() => { if (!active) onChange(channel) }}
            style={[styles.chip, active && styles.chipActive]}
            activeOpacity={0.75}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            accessibilityLabel={t(`next_action_types.${channel}`)}
          >
            {channel === 'whatsapp' ? <LineIcon name="whatsapp" size={13} color={colors.text} /> : null}
            <Text style={[styles.chipText, active && styles.chipTextActive]}>
              {channel === 'whatsapp' ? '' : AUTOMATION_CHANNEL_ICON[channel]}{compact && !active ? '' : `${channel === 'whatsapp' ? '' : ' '}${t(`next_action_types.${channel}`)}`}
            </Text>
          </TouchableOpacity>
        )
      })}
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    chipActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
    chipText: { fontSize: 11.5, fontFamily: fonts.medium, color: colors.textSecondary },
    chipTextActive: { color: colors.primary, fontFamily: fonts.semibold },
  })
}
