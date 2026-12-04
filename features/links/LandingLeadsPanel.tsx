import { useMemo, useState } from 'react'
import { View, Text, TouchableOpacity, Switch, StyleSheet, ActivityIndicator } from 'react-native'
import { useTranslation } from 'react-i18next'
import * as Clipboard from 'expo-clipboard'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { useAuth } from '@/features/auth/AuthProvider'
import type { UserLink } from '@/shared/lib/types'
import { LandingClaimTakenError } from './linkService'
import { useLandingRegistered } from './useLandingRegistered'

// LANDING-LEADS-1/2 — sous un lien « landing » : recevoir les prospects de cette landing (schéma B).
//   • Landing déclarée par l'owner : connexion automatique. La landing désigne le conseiller par son « p »
//     et confirme son e-mail ; rien à transmettre.
//   • Sinon : code de liaison à transmettre au gestionnaire de la landing (mode secours).
export function LandingLeadsPanel({ link, dirty, onToggle, onRegenerate }: {
  link: UserLink | undefined
  dirty: boolean
  onToggle: (link: UserLink, enabled: boolean) => Promise<void>
  onRegenerate: (linkId: string) => Promise<void>
}) {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const { session } = useAuth()
  const registered = useLandingRegistered(link?.lead_host)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [showCode, setShowCode] = useState(false)
  const [confirmRegen, setConfirmRegen] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  if (!link) return <Text style={styles.hint}>{t('landing_leads.save_first')}</Text>

  const enabled = !!link.accepts_leads
  const locale = i18n.language === 'fr' ? 'fr-FR' : 'en-US'
  const host = link.lead_host ?? link.url
  const automatic = registered === true
  const awaitingReview = enabled && !!link.lead_review_requested_at && !link.lead_approved

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setErrorMsg(null)
    try { await action() }
    catch (e) {
      if (e instanceof LandingClaimTakenError) setErrorMsg(t('landing_leads.claim_taken', { p: link?.lead_p ?? '' }))
      else { console.error('[landingLeads]', e); setErrorMsg(t('common.error')) }
    }
    finally { setBusy(false) }
  }

  async function copyCode() {
    if (!link?.lead_code) return
    await Clipboard.setStringAsync(link.lead_code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const codeBlock = link.lead_code ? (
    <>
      <Text style={styles.label}>{t('landing_leads.code_label')}</Text>
      <View style={styles.codeRow}>
        <Text style={styles.code} selectable numberOfLines={1}>{link.lead_code}</Text>
        <TouchableOpacity style={styles.smallBtn} onPress={copyCode} activeOpacity={0.8}>
          <Text style={styles.smallBtnText}>{copied ? `✓ ${t('landing_leads.copied')}` : t('landing_leads.copy')}</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.hint}>{t('landing_leads.code_hint')}</Text>
      {confirmRegen ? (
        <View style={styles.confirm}>
          <Text style={styles.hint}>{t('landing_leads.regenerate_warning')}</Text>
          <View style={styles.confirmActions}>
            <TouchableOpacity onPress={() => setConfirmRegen(false)}><Text style={styles.cancel}>{t('common.cancel')}</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => { setConfirmRegen(false); run(() => onRegenerate(link.id)) }}><Text style={styles.danger}>{t('landing_leads.regenerate_confirm')}</Text></TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity onPress={() => setConfirmRegen(true)} disabled={busy}>
          <Text style={styles.link}>↻ {t('landing_leads.regenerate')}</Text>
        </TouchableOpacity>
      )}
    </>
  ) : null

  return (
    <View style={styles.box}>
      <View style={styles.switchRow}>
        <View style={styles.switchText}>
          <Text style={styles.title}>{t('landing_leads.toggle')}</Text>
          <Text style={styles.hint}>{t('landing_leads.toggle_hint', { host })}</Text>
        </View>
        {busy ? <ActivityIndicator color={colors.primary} /> : (
          <Switch
            value={enabled}
            disabled={dirty}
            onValueChange={v => run(() => onToggle(link, v))}
            trackColor={{ false: colors.border, true: colors.success }}
            thumbColor={colors.card}
            accessibilityLabel={t('landing_leads.toggle')}
          />
        )}
      </View>
      {dirty ? <Text style={styles.hint}>{t('landing_leads.save_changes_first')}</Text> : null}

      {enabled ? (
        <>
          {registered === null ? <ActivityIndicator color={colors.primary} style={{ alignSelf: 'flex-start' }} /> : null}
          {automatic ? (
            link.lead_p ? (
              <View style={styles.statusOk}>
                <Text style={styles.statusOkText}>✓ {t('landing_leads.auto_connected', { p: link.lead_p })}</Text>
                <Text style={styles.hint}>{t('landing_leads.auto_email', { email: session?.user?.email ?? '' })}</Text>
              </View>
            ) : (
              <View style={styles.statusWarn}><Text style={styles.statusWarnText}>{t('landing_leads.auto_missing_p')}</Text></View>
            )
          ) : null}
          {awaitingReview ? (
            <View style={styles.statusWarn}><Text style={styles.statusWarnText}>⏳ {t('landing_leads.awaiting_review')}</Text></View>
          ) : null}

          {automatic ? (
            <>
              <TouchableOpacity onPress={() => setShowCode(v => !v)}>
                <Text style={styles.link}>{showCode ? '▾' : '▸'} {t('landing_leads.code_fallback')}</Text>
              </TouchableOpacity>
              {showCode ? codeBlock : null}
            </>
          ) : registered === false ? codeBlock : null}

          <Text style={styles.last}>
            {link.last_lead_at
              ? t('landing_leads.last_lead', { date: new Date(link.last_lead_at).toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) })
              : t('landing_leads.no_lead_yet')}
          </Text>
        </>
      ) : null}
      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    box: { marginTop: 6, padding: 12, borderRadius: 12, backgroundColor: colors.bgDim, gap: 6 },
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    switchText: { flex: 1, gap: 2 },
    title: { fontSize: 13.5, fontFamily: fonts.semibold, color: colors.text },
    label: { fontSize: 12, fontFamily: fonts.semibold, color: colors.textSecondary, marginTop: 4 },
    codeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    code: { flex: 1, fontSize: 13, fontFamily: fonts.medium, color: colors.text, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
    smallBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primaryLight },
    smallBtnText: { fontSize: 12.5, fontFamily: fonts.semibold, color: colors.primary },
    hint: { fontSize: 12, lineHeight: 17, fontFamily: fonts.body, color: colors.textTertiary },
    link: { fontSize: 12.5, fontFamily: fonts.semibold, color: colors.primary, marginTop: 2 },
    statusOk: { padding: 10, borderRadius: 8, backgroundColor: colors.successLight, gap: 2 },
    statusOkText: { fontSize: 13, fontFamily: fonts.semibold, color: colors.success },
    statusWarn: { padding: 10, borderRadius: 8, backgroundColor: colors.warningLight },
    statusWarnText: { fontSize: 12.5, lineHeight: 17, fontFamily: fonts.medium, color: colors.warning },
    confirm: { gap: 6, padding: 10, borderRadius: 8, backgroundColor: colors.card },
    confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 18 },
    cancel: { fontSize: 13, fontFamily: fonts.medium, color: colors.textSecondary },
    danger: { fontSize: 13, fontFamily: fonts.semibold, color: colors.danger },
    last: { fontSize: 12.5, fontFamily: fonts.medium, color: colors.textSecondary, marginTop: 4 },
    error: { fontSize: 12.5, fontFamily: fonts.medium, color: colors.danger },
  })
}
