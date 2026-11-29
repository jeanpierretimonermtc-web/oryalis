import type { ReactNode } from 'react'
import { View, Text, StyleSheet } from 'react-native'
import type { StyleProp, TextStyle, ViewStyle } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { LineIcon } from './LineIcon'

// Icône d'un canal de contact : le vrai logo WhatsApp, l'émoji habituel pour les autres canaux.
export function ChannelIcon({ channel, emoji, size = 14, style }: {
  channel: string | null | undefined
  emoji: string | null | undefined
  size?: number
  style?: StyleProp<TextStyle>
}) {
  const { colors } = useTheme()
  if (channel === 'whatsapp') return <LineIcon name="whatsapp" size={size} color={colors.text} />
  if (!emoji) return null
  return <Text style={style}>{emoji}</Text>
}

// Icône du canal suivie d'un libellé. Hors WhatsApp, le rendu reste un seul texte « émoji libellé ».
export function ChannelLabel({ channel, emoji, children, style, numberOfLines, size = 14, center, containerStyle }: {
  channel: string | null | undefined
  emoji: string | null | undefined
  children: ReactNode
  style?: StyleProp<TextStyle>
  numberOfLines?: number
  size?: number
  center?: boolean
  containerStyle?: StyleProp<ViewStyle>
}) {
  const { colors } = useTheme()
  if (channel !== 'whatsapp') {
    return <Text style={style} numberOfLines={numberOfLines}>{emoji ? `${emoji} ` : ''}{children}</Text>
  }
  return (
    <View style={[styles.row, center && styles.center, containerStyle]}>
      <LineIcon name="whatsapp" size={size} color={colors.text} />
      <Text style={[style, styles.text]} numberOfLines={numberOfLines}>{children}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  center: { justifyContent: 'center' },
  text: { flexShrink: 1 },
})
