import { useMemo, useState } from 'react'
import { View, Text, Image, StyleSheet } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { getRoleColors, getPrimaryRole } from '@/shared/theme/roleColors'
import { gravatarUrl } from '@/shared/lib/gravatar'
import { fonts } from '@/shared/theme/fonts'
import type { ContactRole } from '@/shared/lib/types'

function initials(name: string) {
  const parts = name.trim().split(' ').filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

// Couleur par rôle, comme les badges de rôle et la fiche contact.
// Ordre de priorité de la photo : upload manuel → Gravatar (si un email existe) → initiales.
export function ClientAvatar({ name, avatarUrl, contactRole, email, size = 46 }: {
  name: string
  avatarUrl: string | null | undefined
  contactRole: ContactRole[] | null | undefined
  email: string | null | undefined
  size?: number
}) {
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(size), [size])
  const rc = getRoleColors(getPrimaryRole(contactRole ?? []), colors)
  const [gravatarFailed, setGravatarFailed] = useState(false)
  const photoUrl = avatarUrl ?? (email && !gravatarFailed ? gravatarUrl(email) : null)
  if (photoUrl) {
    return (
      <View style={[styles.ring, { borderColor: rc.text }]}>
        <Image
          source={{ uri: photoUrl }}
          style={styles.ringImg}
          onError={() => { if (!avatarUrl) setGravatarFailed(true) }}
        />
      </View>
    )
  }
  return (
    <View style={[styles.circle, { backgroundColor: rc.bg }]}>
      <Text style={[styles.text, { color: rc.text }]}>{initials(name)}</Text>
    </View>
  )
}

function makeStyles(size: number) {
  const inner = size - 8
  return StyleSheet.create({
    circle:  { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    text:    { fontSize: Math.round(size * 0.37), fontFamily: fonts.bold },
    ring:    { width: size, height: size, borderRadius: size / 2, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    ringImg: { width: inner, height: inner, borderRadius: inner / 2 },
  })
}
