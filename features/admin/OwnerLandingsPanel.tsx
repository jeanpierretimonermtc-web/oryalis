import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import * as Clipboard from 'expo-clipboard'
import { Button } from '@/shared/components/ui/Button'
import { Input } from '@/shared/components/ui/Input'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { SOFT_CARD_SHADOW } from '@/shared/theme/elevation'
import {
  listOwnerLandingReviews, listOwnerLandingSites, reviewOwnerLandingLink, saveOwnerLandingSite, setOwnerLandingSiteActive,
  type OwnerLandingReview, type OwnerLandingSite,
} from './adminService'

// LANDING-LEADS-2 — landings connectées : déclarer une landing (clé secrète affichée une seule fois),
// la couper, et valider les connexions dont l'e-mail transmis ne correspond pas au compte du conseiller.
export function OwnerLandingsPanel() {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const locale = i18n.language === 'fr' ? 'fr-FR' : 'en-US'
  const [sites, setSites] = useState<OwnerLandingSite[]>([])
  const [reviews, setReviews] = useState<OwnerLandingReview[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [host, setHost] = useState('')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [secret, setSecret] = useState<{ host: string; value: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [rotateHost, setRotateHost] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setFailed(false)
    try {
      const [s, r] = await Promise.all([listOwnerLandingSites(), listOwnerLandingReviews()])
      setSites(s); setReviews(r)
    } catch (e) { console.error('[owner.landings]', e); setFailed(true) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  const fmt = (d: string | null) => d ? new Date(d).toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

  async function act(action: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('')
    try { await action(); await load() }
    catch (e) { console.error('[owner.landings]', e); setError(t('owner.landings_error')) }
    finally { setBusy(false) }
  }

  function createOrRotate(targetHost: string, targetLabel: string) {
    void act(async () => {
      const value = await saveOwnerLandingSite(targetHost, targetLabel)
      setSecret({ host: targetHost.replace(/^https?:\/\//i, '').replace(/[/:?#].*$/, '').toLowerCase(), value })
      setCopied(false)
      setHost(''); setLabel(''); setRotateHost(null)
    })
  }

  async function copySecret() {
    if (!secret) return
    await Clipboard.setStringAsync(secret.value)
    setCopied(true)
  }

  if (loading) return <ActivityIndicator color={colors.primary} />
  if (failed) return <Text style={styles.error}>{t('owner.landings_error')}</Text>

  return (
    <View style={styles.wrap}>
      {secret ? (
        <View style={[styles.card, styles.secretCard]}>
          <Text style={styles.cardTitle}>{t('owner.landings_secret_title', { host: secret.host })}</Text>
          <Text style={styles.warn}>{t('owner.landings_secret_once')}</Text>
          <Text style={styles.secret} selectable>{secret.value}</Text>
          <View style={styles.row}>
            <Button label={copied ? `✓ ${t('owner.landings_copied')}` : t('owner.landings_copy')} onPress={copySecret} size="sm" />
            <Button label={t('owner.landings_secret_done')} onPress={() => setSecret(null)} variant="secondary" size="sm" />
          </View>
          <Text style={styles.meta}>{t('owner.landings_secret_where')}</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('owner.landings_reviews_title', { count: reviews.length })}</Text>
        {reviews.length === 0 ? <Text style={styles.meta}>{t('owner.landings_reviews_empty')}</Text> : reviews.map(r => (
          <View key={r.link_id} style={styles.item}>
            <Text style={styles.itemTitle}>{r.full_name || r.account_email} · {r.host} · p={r.p}</Text>
            <Text style={styles.meta}>{t('owner.landings_review_emails', { account: r.account_email, claimed: r.claimed_email ?? '—' })}</Text>
            <Text style={styles.meta}>{t('owner.landings_review_pending', { count: r.pending, date: fmt(r.requested_at) })}</Text>
            <View style={styles.row}>
              <Button label={t('owner.landings_approve')} onPress={() => act(async () => { const n = await reviewOwnerLandingLink(r.link_id, true); setNotice(t('owner.landings_approved', { count: n })) })} size="sm" disabled={busy} />
              <Button label={t('owner.landings_reject')} onPress={() => act(async () => { await reviewOwnerLandingLink(r.link_id, false); setNotice(t('owner.landings_rejected')) })} variant="danger" size="sm" disabled={busy} />
            </View>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('owner.landings_sites_title')}</Text>
        {sites.length === 0 ? <Text style={styles.meta}>{t('owner.landings_sites_empty')}</Text> : sites.map(s => (
          <View key={s.id} style={styles.item}>
            <View style={styles.siteHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{s.label ? `${s.label} · ` : ''}{s.host}</Text>
                <Text style={styles.meta}>{t('owner.landings_site_stats', { count: s.connected, date: fmt(s.last_lead_at) })}</Text>
              </View>
              <Switch value={s.active} onValueChange={v => act(() => setOwnerLandingSiteActive(s.id, v))} disabled={busy}
                trackColor={{ false: colors.border, true: colors.success }} thumbColor={colors.card} accessibilityLabel={t('owner.landings_active')} />
            </View>
            {rotateHost === s.host ? (
              <View style={styles.confirm}>
                <Text style={styles.warn}>{t('owner.landings_rotate_warning')}</Text>
                <View style={styles.row}>
                  <Button label={t('common.cancel')} onPress={() => setRotateHost(null)} variant="secondary" size="sm" />
                  <Button label={t('owner.landings_rotate_confirm')} onPress={() => createOrRotate(s.host, s.label ?? '')} variant="danger" size="sm" disabled={busy} />
                </View>
              </View>
            ) : (
              <TouchableOpacity onPress={() => setRotateHost(s.host)}><Text style={styles.link}>↻ {t('owner.landings_rotate')}</Text></TouchableOpacity>
            )}
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('owner.landings_add_title')}</Text>
        <Text style={styles.meta}>{t('owner.landings_add_hint')}</Text>
        <Input label={t('owner.landings_host')} value={host} onChangeText={setHost} placeholder="omega3-faire-le-point.pages.dev" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <Input label={t('owner.landings_label')} value={label} onChangeText={setLabel} placeholder="Oméga-3 Zinzino" />
        <Button label={t('owner.landings_add')} onPress={() => createOrRotate(host, label)} disabled={busy || host.trim().length < 4} loading={busy} />
      </View>

      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: 12 },
    card: { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 8, ...SOFT_CARD_SHADOW },
    secretCard: { borderColor: colors.warning, backgroundColor: colors.warningLight },
    cardTitle: { fontSize: 15, fontFamily: fonts.semibold, color: colors.text },
    item: { gap: 4, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
    itemTitle: { fontSize: 14, fontFamily: fonts.semibold, color: colors.text },
    siteHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    meta: { fontSize: 12.5, lineHeight: 18, fontFamily: fonts.body, color: colors.textSecondary },
    warn: { fontSize: 12.5, lineHeight: 18, fontFamily: fonts.medium, color: colors.warning },
    secret: { fontSize: 13, fontFamily: fonts.medium, color: colors.text, backgroundColor: colors.card, borderRadius: 8, padding: 10, borderWidth: 1, borderColor: colors.border },
    row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 4 },
    confirm: { gap: 6, padding: 10, borderRadius: 8, backgroundColor: colors.bgDim },
    link: { fontSize: 12.5, fontFamily: fonts.semibold, color: colors.primary },
    notice: { fontSize: 13, fontFamily: fonts.medium, color: colors.success },
    error: { fontSize: 13, fontFamily: fonts.medium, color: colors.danger },
  })
}
