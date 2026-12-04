import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, ActivityIndicator } from 'react-native'
import { Stack } from 'expo-router'
import { Pencil } from 'lucide-react-native'
import { useTranslation } from 'react-i18next'
import * as Clipboard from 'expo-clipboard'
import { Button } from '@/shared/components/ui/Button'
import { LinkKindIcon } from '@/shared/components/ui/LinkKindIcon'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { settingsScreenOptions } from '@/features/settings/SettingsBackButton'
import { useBrands } from '@/features/brands/useBrands'
import { useMyLinks } from '@/features/links/useMyLinks'
import { LandingLeadsPanel } from '@/features/links/LandingLeadsPanel'
import { SOCIAL_KINDS, GENERAL_KINDS, BRAND_KINDS, normalizeLinkUrl, formatLinksForMessage } from '@/features/links/linkService'
import type { LinkDraft } from '@/features/links/linkService'
import type { UserLinkKind } from '@/shared/lib/types'

type Slot = { id?: string; url: string; label?: string }
type Other = { key: string; id?: string; label: string; url: string }

const PLACEHOLDER: Partial<Record<UserLinkKind, string>> = {
  instagram: 'instagram.com/…', facebook: 'facebook.com/…', tiktok: 'tiktok.com/@…', youtube: 'youtube.com/@…',
  linkedin: 'linkedin.com/in/…', whatsapp: 'wa.me/33612345678', website: 'monsite.fr', booking: 'calendly.com/…', landing: 'ma-landing.pages.dev/?p=…',
}

// MY-LINKS-1 — « Mes liens » : réseaux sociaux, site, prise de RDV, et par marque (site de commande,
// landing page). Une seule source pour tous les liens à partager.
export default function MyLinksScreen() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const { links, loading, unavailable, error, save, toggleLandingLeads, regenerateLeadCode } = useMyLinks()
  const { brands } = useBrands()

  const [slots, setSlots] = useState<Record<string, Slot>>({})
  const [others, setOthers] = useState<Other[]>([])
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  // Modifications pas encore enregistrées : la réception des prospects recharge les liens.
  const [dirty, setDirty] = useState(false)
  const labelRefs = useRef<Record<string, TextInput | null>>({})

  const slotKey = (kind: UserLinkKind, brandId: string | null) => `${brandId ?? 'general'}:${kind}`

  useEffect(() => {
    const next: Record<string, Slot> = {}
    const nextOthers: Other[] = []
    for (const l of links) {
      if (l.kind === 'other') nextOthers.push({ key: l.id, id: l.id, label: l.label ?? '', url: l.url })
      else if (!next[slotKey(l.kind, l.brand_id)]) next[slotKey(l.kind, l.brand_id)] = { id: l.id, url: l.url, label: l.label ?? undefined }
    }
    setSlots(next)
    setOthers(nextOthers)
    setDirty(false)
  }, [links])

  const kindLabel = (kind: UserLinkKind) => t(`links.kinds.${kind}`)
  const setSlot = (key: string, url: string) => { setSaved(false); setDirty(true); setSlots(prev => ({ ...prev, [key]: { ...prev[key], url } })) }
  const setSlotLabel = (key: string, label: string) => { setSaved(false); setDirty(true); setSlots(prev => ({ ...prev, [key]: { ...(prev[key] ?? { url: '' }), label } })) }
  // Nom personnalisé d'un lien de marque ; vide ou identique au nom par défaut → nom par défaut.
  const customLabel = (kind: UserLinkKind, slot?: Slot) => {
    const value = slot?.label?.trim() ?? ''
    return value && value !== kindLabel(kind) ? value : null
  }

  async function handleSave() {
    setErrorMsg(null)
    const drafts: LinkDraft[] = []
    const invalid: string[] = []
    const pushSlot = (kind: UserLinkKind, brandId: string | null, name: string) => {
      const slot = slots[slotKey(kind, brandId)]
      if (!slot) return
      const label = brandId ? customLabel(kind, slot) : null
      const raw = slot.url.trim()
      const url = raw ? normalizeLinkUrl(raw) : ''
      if (url === null) { invalid.push(label ?? name); return }
      drafts.push({ id: slot.id, brand_id: brandId, kind, url, label })
    }
    for (const k of SOCIAL_KINDS) pushSlot(k, null, kindLabel(k))
    for (const k of GENERAL_KINDS) pushSlot(k, null, kindLabel(k))
    for (const b of brands) for (const k of BRAND_KINDS) pushSlot(k, b.id, `${kindLabel(k)} ${b.name}`)
    for (const o of others) {
      const raw = o.url.trim()
      const url = raw ? normalizeLinkUrl(raw) : ''
      if (url === null) { invalid.push(o.label || kindLabel('other')); continue }
      drafts.push({ id: o.id, brand_id: null, kind: 'other', url, label: o.label })
    }
    if (invalid.length > 0) { setErrorMsg(t('links.invalid', { fields: invalid.join(', ') })); return }
    setSaving(true)
    try {
      await save(drafts)
      setSaved(true)
    } catch (e) {
      console.error('[links.save]', e)
      setErrorMsg(t('common.error'))
    } finally {
      setSaving(false)
    }
  }

  async function handleCopy() {
    const text = formatLinksForMessage(links, kindLabel, id => brands.find(b => b.id === id)?.name ?? null)
    if (!text) { setErrorMsg(t('links.nothing_to_copy')); return }
    await Clipboard.setStringAsync(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const row = (kind: UserLinkKind, brandId: string | null) => {
    const key = slotKey(kind, brandId)
    return (
      <View key={key} style={styles.row}>
        <LinkKindIcon kind={kind} size={32} />
        <View style={styles.rowBody}>
          {brandId ? (
            <View style={styles.labelRow}>
              <TextInput
                ref={el => { labelRefs.current[key] = el }}
                style={styles.labelInput}
                value={slots[key]?.label === undefined ? kindLabel(kind) : slots[key]?.label}
                onChangeText={v => setSlotLabel(key, v)}
                placeholder={kindLabel(kind)}
                placeholderTextColor={colors.textTertiary}
                maxLength={80}
                selectTextOnFocus
                accessibilityLabel={t('links.rename', { name: kindLabel(kind) })}
              />
              <TouchableOpacity onPress={() => labelRefs.current[key]?.focus()} hitSlop={10} accessibilityLabel={t('links.rename', { name: kindLabel(kind) })}>
                <Pencil size={14} color={colors.primary} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>
          ) : (
            <Text style={styles.rowLabel}>{kindLabel(kind)}</Text>
          )}
          <TextInput
            style={styles.input}
            value={slots[key]?.url ?? ''}
            onChangeText={v => setSlot(key, v)}
            placeholder={PLACEHOLDER[kind] ?? 'https://…'}
            placeholderTextColor={colors.textTertiary}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {kind === 'landing' && brandId ? (
            <LandingLeadsPanel
              link={links.find(l => l.id === slots[key]?.id)}
              dirty={dirty}
              onToggle={toggleLandingLeads}
              onRegenerate={regenerateLeadCode}
            />
          ) : null}
        </View>
      </View>
    )
  }

  if (loading) return (
    <>
      <Stack.Screen options={settingsScreenOptions(t('links.title'))} />
      <View style={styles.loader}><ActivityIndicator color={colors.primary} /></View>
    </>
  )

  return (
    <>
      <Stack.Screen options={settingsScreenOptions(t('links.title'))} />
      <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={styles.intro}>{t('links.intro')}</Text>
        {brands.length > 0 ? <Text style={styles.hint}>{t('links.rename_hint')}</Text> : null}

        {unavailable || error ? (
          <View style={styles.notice}><Text style={styles.noticeText}>{t(unavailable ? 'links.unavailable' : 'common.error')}</Text></View>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('links.section_socials')}</Text>
              {SOCIAL_KINDS.map(k => row(k, null))}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('links.section_general')}</Text>
              {GENERAL_KINDS.map(k => row(k, null))}
            </View>

            {brands.length === 0 ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('links.section_brands')}</Text>
                <Text style={styles.hint}>{t('links.no_brands')}</Text>
              </View>
            ) : brands.map(b => (
              <View key={b.id} style={styles.card}>
                <Text style={styles.cardTitle}>{t('links.section_brand', { brand: b.name })}</Text>
                {BRAND_KINDS.map(k => row(k, b.id))}
              </View>
            ))}

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('links.section_other')}</Text>
              {others.map((o, i) => (
                <View key={o.key} style={styles.row}>
                  <LinkKindIcon kind="other" size={32} />
                  <View style={styles.rowBody}>
                    <TextInput
                      style={[styles.input, styles.inputLabel]}
                      value={o.label}
                      onChangeText={v => { setSaved(false); setDirty(true); setOthers(prev => prev.map((x, j) => j === i ? { ...x, label: v } : x)) }}
                      placeholder={t('links.label_placeholder')}
                      placeholderTextColor={colors.textTertiary}
                    />
                    <TextInput
                      style={styles.input}
                      value={o.url}
                      onChangeText={v => { setSaved(false); setDirty(true); setOthers(prev => prev.map((x, j) => j === i ? { ...x, url: v } : x)) }}
                      placeholder="https://…"
                      placeholderTextColor={colors.textTertiary}
                      keyboardType="url"
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  </View>
                  <TouchableOpacity onPress={() => { setSaved(false); setDirty(true); setOthers(prev => prev.filter((_, j) => j !== i)) }} hitSlop={8} accessibilityLabel={t('links.remove')}>
                    <Text style={styles.remove}>✕</Text>
                  </TouchableOpacity>
                </View>
              ))}
              <TouchableOpacity onPress={() => { setDirty(true); setOthers(prev => [...prev, { key: `new-${Date.now()}`, label: '', url: '' }]) }} activeOpacity={0.7}>
                <Text style={styles.addLink}>+ {t('links.add_other')}</Text>
              </TouchableOpacity>
            </View>

            {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
            <Button label={saved ? `✓  ${t('settings.saved')}` : t('settings.save')} onPress={handleSave} loading={saving} />
            <Button label={copied ? `✓  ${t('links.copied')}` : t('links.copy')} onPress={handleCopy} variant="secondary" />
            <Text style={styles.hint}>{t('links.copy_hint')}</Text>
          </>
        )}
      </ScrollView>
    </>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    loader: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
    container: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 16, gap: 14, maxWidth: 720, alignSelf: 'center', width: '100%', paddingBottom: 48 },
    intro: { fontSize: 14, lineHeight: 20, fontFamily: fonts.body, color: colors.textSecondary },
    card: { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 12 },
    cardTitle: { fontSize: 15, fontFamily: fonts.semibold, color: colors.text },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    rowBody: { flex: 1, gap: 4 },
    rowLabel: { fontSize: 12.5, fontFamily: fonts.medium, color: colors.textSecondary },
    labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    labelInput: { flex: 1, maxWidth: 260, fontSize: 13, fontFamily: fonts.semibold, color: colors.text, paddingVertical: 3, paddingHorizontal: 0, borderBottomWidth: 1, borderBottomColor: colors.border, borderStyle: 'dashed' },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, fontFamily: fonts.body, color: colors.text, backgroundColor: colors.bg },
    inputLabel: { fontFamily: fonts.medium },
    remove: { fontSize: 16, color: colors.textTertiary, paddingHorizontal: 4 },
    addLink: { fontSize: 14, fontFamily: fonts.semibold, color: colors.primary },
    hint: { fontSize: 12.5, lineHeight: 18, fontFamily: fonts.body, color: colors.textTertiary },
    notice: { backgroundColor: colors.bgDim, borderRadius: 12, padding: 14 },
    noticeText: { fontSize: 14, fontFamily: fonts.body, color: colors.textSecondary },
    error: { fontSize: 13, fontFamily: fonts.medium, color: colors.danger },
  })
}
