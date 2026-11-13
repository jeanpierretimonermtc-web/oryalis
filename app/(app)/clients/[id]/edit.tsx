import { useState, useEffect, useMemo } from 'react'
import { ScrollView, View, Text, Switch, StyleSheet, TouchableOpacity, ActivityIndicator, useWindowDimensions } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { updateClient, deleteClient } from '@/features/clients/clientService'
import { logClientEvent } from '@/features/clients/clientEventService'
import { useClient } from '@/features/clients/useClient'
import { useAuth } from '@/features/auth/AuthProvider'
import { Input } from '@/shared/components/ui/Input'
import { DateInput } from '@/shared/components/ui/DateInput'
import { TextArea } from '@/shared/components/ui/TextArea'
import { Button } from '@/shared/components/ui/Button'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { useAppConfig } from '@/features/settings/AppConfigProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { PIPELINE_STAGES } from '@/shared/lib/types'
import type { NetworkPotential, ContactRole, PipelineStage } from '@/shared/lib/types'
import { computeRelationshipHealth, relationshipHealthLabel } from '@/features/clients/relationshipHealth'
import { deriveLastName } from '@/shared/lib/clientName'
import { formatDate } from '@/shared/lib/dateFormat'
import { fetchProgramsForClient } from '@/features/clients/recurringProgramService'
import { useSponsorGraph } from '@/features/network/useNetwork'
import { useBrands, useClientBrands } from '@/features/brands/useBrands'
import { downlineIds, NETWORK_ROLES } from '@/features/network/networkService'
import { ContactPickerModal } from '@/features/network/ContactPickerModal'
import { brandRoleLabel, brandRoleLevel, BRAND_ROLES, BRAND_STATUSES } from '@/features/brands/brandRoleLabels'
import { linkClientBrandWithRole, updateClientBrandNetwork } from '@/features/brands/brandService'
import type { ClientBrandWithBrand } from '@/features/brands/brandService'
import { BrandAvatar } from '@/features/brands/BrandPill'
import type { BrandNetworkRole } from '@/shared/lib/types'
import { TIMEZONE_OPTIONS, timeZoneCity, timeZoneOffsetMinutes, formatUtcOffset } from '@/features/clients/timezones'
import { useStackBack } from '@/shared/lib/useStackBack'

// STATUS-1 — étapes de prospect, puis Client / Partenaire / Leader, ou Perdu.
const PROSPECT_STEPS: PipelineStage[] = ['new_lead', 'contacted', 'presentation_scheduled', 'presentation_completed', 'follow_up']
type StatusChoice = PipelineStage | 'leader'
const NETWORK_POTENTIALS: NetworkPotential[] = ['low', 'medium', 'high']

const SECTION_ACCENTS: Record<string, (colors: ThemeColors) => { fg: string; bg: string }> = {
  'clients.sections.personal': c => ({ fg: c.primary,   bg: c.primaryLight }),
  'clients.sections.status':   c => ({ fg: c.tertiary,  bg: c.tertiaryLight }),
  'clients.sections.profile':  c => ({ fg: c.secondary, bg: c.secondaryLight }),
  'clients.sections.medical':  c => ({ fg: c.danger,    bg: c.dangerLight }),
  'clients.sections.journey':      c => ({ fg: c.warning,   bg: c.warningLight }),
  'clients.sections.development':  c => ({ fg: c.warning,   bg: c.warningLight }),
  'clients.sections.doterra':  c => ({ fg: c.success,   bg: c.successLight }),
}

function SectionCard({ icon, titleKey, children }: { icon: string; titleKey: string; children: React.ReactNode }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const accent = (SECTION_ACCENTS[titleKey] ?? (() => ({ fg: colors.primary, bg: colors.primaryLight })))(colors)
  return (
    <View style={[styles.card, { borderLeftWidth: 3, borderLeftColor: accent.fg }]}>
      <View style={styles.cardHeader}>
        <View style={[styles.cardIconBadge, { backgroundColor: accent.bg }]}>
          <Text style={styles.cardIcon}>{icon}</Text>
        </View>
        <Text style={styles.cardTitle}>{t(titleKey)}</Text>
      </View>
      <View style={styles.cardBody}>{children}</View>
    </View>
  )
}

type StatusRow = { id: string; brand: ClientBrandWithBrand['brand']; link: ClientBrandWithBrand | null; network_role: BrandNetworkRole | null }

export default function EditClientScreen() {
  const { t, i18n } = useTranslation()
  const locale = i18n.language.startsWith('fr') ? 'fr-FR' : 'en-US'
  const { colors, statusColors } = useTheme()
  const { isModuleActive, getRoleLabel, getPipelineStageLabel, getLrpName, profile: businessProfile } = useAppConfig()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const { id } = useLocalSearchParams<{ id: string }>()
  const goBack = useStackBack(`/(app)/clients/${id}`)
  const { width } = useWindowDimensions()
  const isWide = width >= 768
  const { session } = useAuth()

  const { client, loading: clientLoading } = useClient(id)

  const [firstName, setFirstName]           = useState('')
  const [lastName, setLastName]             = useState('')
  const [email, setEmail]                   = useState('')
  const [phone, setPhone]                   = useState('')
  const [isVip, setIsVip]                   = useState(false)
  const [manuallyInactive, setManuallyInactive] = useState(false)
  const [inscriptionDate, setInscriptionDate] = useState('')
  const [birthDate, setBirthDate]           = useState('')
  const [profession, setProfession]         = useState('')
  const [children, setChildren]             = useState('')
  const [source, setSource]                 = useState('')
  const [country, setCountry]               = useState('')
  const [timezone, setTimezone]             = useState<string | null>(null)
  const [tzPickerOpen, setTzPickerOpen]     = useState(false)
  const tzOptions = useMemo(() => TIMEZONE_OPTIONS
    .map(tz => ({ tz, offset: timeZoneOffsetMinutes(tz) }))
    .sort((a, b) => a.offset - b.offset || timeZoneCity(a.tz).localeCompare(timeZoneCity(b.tz)))
    .map(({ tz, offset }) => ({ id: tz, label: timeZoneCity(tz), sub: `${formatUtcOffset(offset)} · ${tz}` })), [])
  const [clientType, setClientType]         = useState('')
  const [interests, setInterests]           = useState('')
  const [particularities, setParticularities] = useState('')
  const [medicalTreatment, setMedicalTreatment] = useState(false)
  const [medicalNotes, setMedicalNotes]     = useState('')
  const [networkPotential, setNetworkPotential] = useState<NetworkPotential | null>(null)
  const [doterraId, setDoterraId]           = useState('')
  const [loyaltyNotes, setLoyaltyNotes]     = useState('')
  const [trackingConsentAt, setTrackingConsentAt] = useState<string | null>(null)
  const [lrpLoyaltyPercent, setLrpLoyaltyPercent] = useState('')
  const [address, setAddress]               = useState('')
  const [contactRole, setContactRole]       = useState<ContactRole[]>(['prospect'])
  const [pipelineStage, setPipelineStage]   = useState<PipelineStage>('new_lead')
  const [sponsorId, setSponsorId]           = useState<string | null>(null)
  const [sponsorPickerOpen, setSponsorPickerOpen] = useState(false)
  const showSponsor = isModuleActive('downline')
  const { links: brandLinks } = useClientBrands(id)
  const { brands: allBrands } = useBrands()
  // Toutes les marques du praticien, rattachées ou non : chaque contact propose les mêmes choix.
  // Choisir un statut dans une marque non rattachée y rattache le contact à l'enregistrement.
  const statusRows = useMemo<StatusRow[]>(() => {
    const byBrand = new Map<string, StatusRow>()
    for (const b of allBrands) byBrand.set(b.id, { id: `brand:${b.id}`, brand: b, link: null, network_role: null })
    for (const l of brandLinks) byBrand.set(l.brand_id, { id: l.id, brand: l.brand, link: l, network_role: l.network_role })
    return [...byBrand.values()].sort((a, b) => a.brand.name.localeCompare(b.brand.name))
  }, [allBrands, brandLinks])
  const [brandRoleDraft, setBrandRoleDraft] = useState<Record<string, BrandNetworkRole>>({})
  const brandRoleOf = (l: { id: string; network_role: BrandNetworkRole | null }) => brandRoleDraft[l.id] ?? l.network_role
  const rowLevel = (role: BrandNetworkRole | null) => (role ? brandRoleLevel(role) : 0)
  const currentStatus: StatusChoice = pipelineStage === 'distributor' && contactRole.includes('leader') ? 'leader' : pipelineStage
  // BRAND-PROSPECT-1 — mode une marque : une seule ligne de statut (celle de la marque) ;
  // multimarque : une ligne par marque, le statut général est le plus avancé.
  const singleBrandRow = businessProfile.activity_type !== 'multi' && statusRows.length === 1 ? statusRows[0] : null
  const bestBrandLevel = statusRows.reduce((m, l) => Math.max(m, rowLevel(brandRoleOf(l))), 0)
  // Une seule marque, pas encore rattachée : le statut général tient lieu de statut de marque.
  const singleRowRole: BrandNetworkRole | null = singleBrandRow
    ? brandRoleOf(singleBrandRow) ?? (currentStatus === 'leader' ? 'leader' : currentStatus === 'distributor' ? 'partner' : currentStatus === 'customer' ? 'customer' : PROSPECT_STEPS.includes(currentStatus as PipelineStage) ? 'prospect' : null)
    : null
  const firstLinkedRow = statusRows.find(r => r.link) ?? null
  // Le rôle découle du statut (même règle que reconcile_contact_status en base).
  function chooseStatus(choice: StatusChoice) {
    if (choice === 'lost') { setPipelineStage('lost'); return }
    if (choice === 'leader') { setPipelineStage('distributor'); setContactRole(['distributor', 'leader']); return }
    setPipelineStage(choice)
    setContactRole(choice === 'customer' ? ['customer'] : choice === 'distributor' ? ['distributor'] : ['prospect'])
  }
  // Statut d'une marque modifié : le statut général suit (même règle que sync_contact_roles_from_brands).
  function chooseBrandRole(linkId: string, role: BrandNetworkRole, prospectStep?: PipelineStage) {
    const next = { ...brandRoleDraft, [linkId]: role }
    setBrandRoleDraft(next)
    const best = statusRows.reduce((m, l) => Math.max(m, rowLevel(next[l.id] ?? l.network_role)), 0)
    if (pipelineStage === 'lost' && !prospectStep) return
    if (best === 4) chooseStatus('leader')
    else if (best === 3) chooseStatus('distributor')
    else if (best === 2) chooseStatus('customer')
    else chooseStatus(prospectStep ?? (PROSPECT_STEPS.includes(pipelineStage) ? pipelineStage : 'new_lead'))
  }
  const { graph: sponsorGraph } = useSponsorGraph(showSponsor)
  // SPONSOR-1 — parrains possibles : membres du réseau, jamais le contact ni sa descendance.
  const sponsorOptions = useMemo(() => {
    if (!id) return []
    const excluded = downlineIds(id, sponsorGraph)
    const sponsorIds = new Set(sponsorGraph.map(n => n.sponsor_id).filter(Boolean))
    return sponsorGraph
      .filter(n => !excluded.has(n.id))
      .filter(n => n.contact_role.some(r => (NETWORK_ROLES as readonly string[]).includes(r)) || sponsorIds.has(n.id) || n.id === sponsorId)
      .map(n => ({ id: n.id, label: n.full_name, sub: n.contact_role.map(r => getRoleLabel(r)).join(' · ') }))
  }, [id, sponsorGraph, sponsorId, getRoleLabel])
  const sponsorName = sponsorId ? sponsorGraph.find(n => n.id === sponsorId)?.full_name ?? '…' : null

  const [saving, setSaving]         = useState(false)
  const [errorMsg, setErrorMsg]     = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  // LRP-4.4 §5 / LRP-4.5 §15 — juste de quoi savoir si un CTA "Voir le programme" a un sens ici
  // (aucune édition de programme sur cet écran, uniquement un lien vers la fiche dédiée) et où
  // il doit mener : programme unique → ouverture directe (jamais un choix arbitraire si 2+
  // programmes existent, auquel cas on renvoie vers la fiche contact qui les liste tous).
  const [recurringProgramIds, setRecurringProgramIds] = useState<string[]>([])

  useEffect(() => {
    if (!client) return
    const fn   = (client.first_name ?? '').trim()
    const ln   = deriveLastName(client.full_name, client.first_name)
    setFirstName(fn)
    setLastName(ln)
    setEmail(client.email ?? '')
    setPhone(client.phone ?? '')
    setIsVip(client.is_vip ?? false)
    setManuallyInactive(client.manually_inactive ?? false)
    setInscriptionDate(client.inscription_date ?? '')
    setBirthDate(client.birth_date ?? '')
    setProfession(client.profession ?? '')
    setChildren(client.children ?? '')
    setSource(client.source ?? '')
    setCountry(client.country ?? '')
    setTimezone(client.timezone ?? null)
    setClientType(client.client_type ?? '')
    setInterests((client.interests ?? []).join(', '))
    setParticularities(client.particularities ?? '')
    setMedicalTreatment(client.medical_treatment ?? false)
    setMedicalNotes(client.medical_notes ?? '')
    setDoterraId(client.doterra_id ?? '')
    setLoyaltyNotes(client.loyalty_notes ?? '')
    setTrackingConsentAt(client.tracking_consent_at ?? null)
    setLrpLoyaltyPercent(client.lrp_loyalty_percent != null ? String(client.lrp_loyalty_percent) : '')
    setAddress(client.address ?? '')
    setNetworkPotential(client.network_potential ?? null)
    setContactRole(client.contact_role?.length ? client.contact_role : ['prospect'])
    setPipelineStage(client.pipeline_stage ?? 'new_lead')
    setSponsorId(client.sponsor_id ?? null)
  }, [client])

  useEffect(() => {
    if (!id) return
    fetchProgramsForClient(id).then(programs => setRecurringProgramIds(programs.map(p => p.id))).catch(() => {})
  }, [id])

  async function handleSave() {
    setErrorMsg(null)
    const fn = firstName.trim()
    const ln = lastName.trim()
    if (!fn && !ln) { setErrorMsg(t('clients.error_name_required')); return }
    const interestList = interests.split(',').map(s => s.trim()).filter(Boolean)
    setSaving(true)
    try {
      const oldPipelineStage = client?.pipeline_stage ?? null
      const oldContactRoles  = [...(client?.contact_role ?? [])].sort().join(',')
      const newContactRoles  = [...contactRole].sort().join(',')

      for (const row of statusRows) {
        const role = brandRoleDraft[row.id]
        if (!role || role === row.network_role) continue
        if (row.link) await updateClientBrandNetwork(row.link.id, { network_role: role })
        else if (session) await linkClientBrandWithRole(session.user.id, id, row.brand.id, role)
      }

      await updateClient(id, {
        first_name: fn || null,
        full_name: [fn, ln].filter(Boolean).join(' '),
        email: email.trim() || null,
        phone: phone.trim() || null,
        is_vip: isVip,
        manually_inactive: manuallyInactive,
        inscription_date: inscriptionDate || null,
        birth_date: birthDate || null,
        profession: profession.trim() || null,
        children: children.trim() || null,
        source: source.trim() || null,
        country: country.trim() || null,
        timezone,
        client_type: clientType.trim() || null,
        interests: interestList,
        particularities: particularities.trim() || null,
        medical_treatment: medicalTreatment,
        medical_notes: medicalNotes.trim() || null,
        doterra_id: doterraId.trim() || null,
        loyalty_notes: loyaltyNotes.trim() || null,
        tracking_consent_at: trackingConsentAt,
        // LRP-4 — lrp_status/next_lrp_date/lrp_frequency_value/lrp_frequency_unit/lrp_start_date
        // ne sont plus écrits depuis ce formulaire (recurring_programs est la source de vérité,
        // voir hint ci-dessus) : ces colonnes gardent leur dernière valeur telle quelle, gelée.
        lrp_loyalty_percent: lrpLoyaltyPercent.trim() ? Math.max(0, Math.min(100, parseInt(lrpLoyaltyPercent, 10) || 0)) : null,
        address: address.trim() || null,
        network_potential: networkPotential,
        contact_role: contactRole,
        pipeline_stage: pipelineStage,
        ...(showSponsor && brandLinks.length === 0 && !(sponsorId && downlineIds(id, sponsorGraph).has(sponsorId)) ? { sponsor_id: sponsorId } : {}),
      })

      // Traçabilité (refonte) — ne doit jamais faire échouer l'enregistrement principal.
      if (session && client) {
        try {
          if (oldPipelineStage !== pipelineStage) {
            await logClientEvent(session.user.id, id, 'pipeline_change', { old_value: oldPipelineStage, new_value: pipelineStage })
          }
          if (oldContactRoles !== newContactRoles) {
            await logClientEvent(session.user.id, id, 'role_change', { old_value: oldContactRoles, new_value: newContactRoles })
          }
        } catch (logError) {
          console.error('[logClientEvent]', logError)
        }
      }

      goBack()
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : t('common.error'))
      console.error('[updateClient]', e)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!confirmDel) { setConfirmDel(true); return }
    setSaving(true)
    try {
      await deleteClient(id)
      router.push('/(app)/clients')
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : t('common.error'))
      console.error('[deleteClient]', e)
    } finally {
      setSaving(false)
    }
  }

  if (clientLoading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator color={colors.primaryAction} size="large" />
      </View>
    )
  }

  const displayName = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ')

  return (
    <>
      <Stack.Screen options={{ title: client?.full_name ?? t('common.edit'), headerBackTitle: '' }} />
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, isWide && styles.contentWide]}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Identité ───────────────────────────────────────────── */}
        <SectionCard icon="👤" titleKey="clients.sections.personal">
          <View style={isWide ? styles.fieldRow : undefined}>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <Input label={t('clients.fields.first_name')} value={firstName} onChangeText={setFirstName} autoCapitalize="words" placeholder="Marie" />
            </View>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <Input label={t('clients.fields.last_name')} value={lastName} onChangeText={setLastName} autoCapitalize="words" placeholder="Dupont" />
            </View>
          </View>
          {displayName ? (
            <View style={styles.namePreviewCard}>
              <Text style={styles.namePreviewLabel}>{t('clients.name_preview')}</Text>
              <Text style={styles.namePreviewValue}>{displayName}</Text>
            </View>
          ) : null}
          <View style={isWide ? styles.fieldRow : undefined}>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <Input label={t('clients.fields.phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            </View>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <Input label={t('clients.fields.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
            </View>
          </View>
          <Input
            label={`${t('clients.fields.address')} (${t('common.optional')})`}
            value={address}
            onChangeText={setAddress}
            placeholder="12 rue des Lilas, 75001 Paris"
          />
          {/* CLIENT-TZ-1 — pays et fuseau ensemble, sous l'adresse : le fuseau affiche l'heure du
              contact à côté de la mienne dans les rendez-vous. */}
          <View style={isWide ? styles.fieldRow : undefined}>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <Input label={`${t('clients.fields.country')} (${t('common.optional')})`} value={country} onChangeText={setCountry} />
            </View>
            <View style={[isWide ? styles.fieldHalf : undefined, styles.fieldGroup]}>
              <Text style={styles.tzLabel}>{t('clients.fields.timezone')}</Text>
              <TouchableOpacity style={styles.sponsorBtn} onPress={() => setTzPickerOpen(true)} activeOpacity={0.75}>
                <Text style={styles.sponsorBtnText} numberOfLines={1}>
                  {timezone ? `🌍 ${timeZoneCity(timezone)} · ${formatUtcOffset(timeZoneOffsetMinutes(timezone))}` : t('clients.tz_same_as_me')}
                </Text>
                <Text style={styles.sponsorBtnChevron}>›</Text>
              </TouchableOpacity>
            </View>
          </View>
          <Text style={styles.sponsorHint}>{t('clients.tz_hint')}</Text>
          <ContactPickerModal
            visible={tzPickerOpen}
            title={t('clients.fields.timezone')}
            options={tzOptions}
            selectedId={timezone}
            meLabel={t('clients.tz_same_as_me')}
            onPick={v => { setTimezone(v); setTzPickerOpen(false) }}
            onClose={() => setTzPickerOpen(false)}
          />
          <View style={isWide ? styles.fieldRow : undefined}>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <DateInput label={t('clients.fields.inscription_date')} value={inscriptionDate} onChangeValue={setInscriptionDate} />
            </View>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <DateInput label={`${t('clients.fields.birth_date')} (${t('common.optional')})`} value={birthDate} onChangeValue={setBirthDate} />
            </View>
          </View>
        </SectionCard>

        {/* ── Statut ─────────────────────────────────────────────── */}
        <SectionCard icon="🏷" titleKey="clients.sections.status">
          {client ? (() => {
            const health = computeRelationshipHealth({
              next_action_at: client.next_action_at,
              last_interaction_at: client.last_interaction_at,
              manually_inactive: manuallyInactive,
              created_at: client.created_at,
            })
            const hc = statusColors[health.tier] ?? { bg: colors.surfaceContainerHigh, text: colors.textSecondary }
            return (
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>{t('clients.computed_health_label')}</Text>
                <View style={[styles.healthPill, { backgroundColor: hc.bg }]}>
                  <Text style={[styles.healthPillText, { color: hc.text }]}>{relationshipHealthLabel(health, t)}</Text>
                </View>
              </View>
            )
          })() : null}
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('clients.fields.is_vip')}</Text>
            <Switch value={isVip} onValueChange={setIsVip} trackColor={{ true: colors.primary }} />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('clients.fields.manually_inactive')}</Text>
            <Switch value={manuallyInactive} onValueChange={setManuallyInactive} trackColor={{ true: colors.primary }} />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('clients.fields.tracking_consent')}</Text>
            <Switch
              value={!!trackingConsentAt}
              onValueChange={(v) => setTrackingConsentAt(v ? new Date().toISOString() : null)}
              trackColor={{ true: colors.primary }}
            />
          </View>
          {trackingConsentAt ? (
            <Text style={styles.consentDate}>
              {t('clients.tracking_consent_recorded_at', { date: formatDate(trackingConsentAt, locale) })}
            </Text>
          ) : null}
          {/* STATUS-1 — un seul statut : étapes de prospect → Client → Partenaire, ou Perdu. Le
              rôle en découle (synchronisé en base) ; avec des marques, Partenaire / Leader se
              règlent marque par marque dans « Ses marques ». */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{t('clients.status_label')}</Text>
            {singleBrandRow ? (
              // Mode une marque : Prospect (étapes) → Client → Partenaire → Leader, ou Perdu.
              <>
                <Text style={styles.statusGroupLabel}>{t('clients.status_prospect_group')}</Text>
                <View style={styles.chipRow}>
                  {PROSPECT_STEPS.map(step => {
                    const active = pipelineStage === step && singleRowRole === 'prospect'
                    return (
                      <TouchableOpacity key={step} style={[styles.smallChip, active && styles.smallChipActive]} onPress={() => chooseBrandRole(singleBrandRow.id, 'prospect', step)} activeOpacity={0.7}>
                        <Text style={[styles.smallChipText, active && styles.smallChipTextActive]}>{getPipelineStageLabel(step)}</Text>
                      </TouchableOpacity>
                    )
                  })}
                </View>
                <View style={styles.chipRow}>
                  {BRAND_ROLES.map(role => {
                    const active = pipelineStage !== 'lost' && singleRowRole === role
                    return (
                      <TouchableOpacity key={role} style={[styles.smallChip, active && styles.smallChipActive]} onPress={() => chooseBrandRole(singleBrandRow.id, role)} activeOpacity={0.7}>
                        <Text style={[styles.smallChipText, active && styles.smallChipTextActive]}>{brandRoleLabel(singleBrandRow.brand, role, getRoleLabel)}</Text>
                      </TouchableOpacity>
                    )
                  })}
                  <TouchableOpacity style={[styles.smallChip, pipelineStage === 'lost' && styles.smallChipActive]} onPress={() => pipelineStage === 'lost' ? chooseBrandRole(singleBrandRow.id, singleRowRole ?? 'prospect', PROSPECT_STEPS[0]) : chooseStatus('lost')} activeOpacity={0.7}>
                    <Text style={[styles.smallChipText, pipelineStage === 'lost' && styles.smallChipTextActive]}>{getPipelineStageLabel('lost')}</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : statusRows.length > 0 ? (
              // Multimarque : étapes de prospect seulement si le contact n'est client nulle part.
              <>
                {bestBrandLevel <= 1 ? (
                  <>
                    <Text style={styles.statusGroupLabel}>{t('clients.status_prospect_group')}</Text>
                    <View style={styles.chipRow}>
                      {PROSPECT_STEPS.map(step => (
                        <TouchableOpacity key={step} style={[styles.smallChip, currentStatus === step && styles.smallChipActive]} onPress={() => chooseStatus(step)} activeOpacity={0.7}>
                          <Text style={[styles.smallChipText, currentStatus === step && styles.smallChipTextActive]}>{getPipelineStageLabel(step)}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                ) : null}
                {statusRows.map(l => (
                  <View key={l.id} style={styles.brandStatusRow}>
                    <View style={styles.brandStatusName}>
                      <BrandAvatar brand={l.brand} size={20} />
                      <Text style={styles.brandStatusText} numberOfLines={1}>{l.brand.name}</Text>
                    </View>
                    <View style={styles.chipRow}>
                      {BRAND_STATUSES.map(role => {
                        const active = brandRoleOf(l) === role
                        return (
                          <TouchableOpacity key={role} style={[styles.smallChip, active && styles.smallChipActive]} onPress={() => chooseBrandRole(l.id, role)} activeOpacity={0.7}>
                            <Text style={[styles.smallChipText, active && styles.smallChipTextActive]}>{brandRoleLabel(l.brand, role, getRoleLabel)}</Text>
                          </TouchableOpacity>
                        )
                      })}
                    </View>
                  </View>
                ))}
                <View style={styles.chipRow}>
                  <TouchableOpacity style={[styles.smallChip, pipelineStage === 'lost' && styles.smallChipActive]} onPress={() => pipelineStage !== 'lost' ? chooseStatus('lost') : firstLinkedRow ? chooseBrandRole(firstLinkedRow.id, brandRoleOf(firstLinkedRow) ?? 'prospect', PROSPECT_STEPS[0]) : chooseStatus(PROSPECT_STEPS[0])} activeOpacity={0.7}>
                    <Text style={[styles.smallChipText, pipelineStage === 'lost' && styles.smallChipTextActive]}>{getPipelineStageLabel('lost')}</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              // Sans marque : étapes de prospect → Client → Partenaire → Leader, ou Perdu.
              <>
                <Text style={styles.statusGroupLabel}>{t('clients.status_prospect_group')}</Text>
                <View style={styles.chipRow}>
                  {PROSPECT_STEPS.map(step => (
                    <TouchableOpacity key={step} style={[styles.smallChip, currentStatus === step && styles.smallChipActive]} onPress={() => chooseStatus(step)} activeOpacity={0.7}>
                      <Text style={[styles.smallChipText, currentStatus === step && styles.smallChipTextActive]}>{getPipelineStageLabel(step)}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.chipRow}>
                  {(['customer', 'distributor', 'leader', 'lost'] as StatusChoice[]).map(choice => (
                    <TouchableOpacity key={choice} style={[styles.smallChip, currentStatus === choice && styles.smallChipActive]} onPress={() => chooseStatus(choice)} activeOpacity={0.7}>
                      <Text style={[styles.smallChipText, currentStatus === choice && styles.smallChipTextActive]}>
                        {choice === 'leader' ? getRoleLabel('leader') : choice === 'distributor' ? getRoleLabel('distributor') : getPipelineStageLabel(choice)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
            {statusRows.length > 1 ? <Text style={styles.sponsorHint}>{t('clients.status_brand_rows_hint')}</Text> : null}
          </View>
          {/* BRAND-NETWORK-1 — avec des marques, parrain et rôle se règlent marque par marque. */}
          {showSponsor && brandLinks.length > 0 ? (
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{t('network.sponsor_label')}</Text>
              <Text style={styles.sponsorHint}>{t('network.sponsor_per_brand_hint')}</Text>
            </View>
          ) : showSponsor ? (
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{t('network.sponsor_label')}</Text>
              <TouchableOpacity style={styles.sponsorBtn} onPress={() => setSponsorPickerOpen(true)} activeOpacity={0.75}>
                <Text style={styles.sponsorBtnText}>{sponsorName ?? t('network.sponsor_me')}</Text>
                <Text style={styles.sponsorBtnChevron}>›</Text>
              </TouchableOpacity>
              <Text style={styles.sponsorHint}>{t('network.sponsor_hint')}</Text>
            </View>
          ) : null}
        </SectionCard>

        <ContactPickerModal
          visible={sponsorPickerOpen}
          title={t('network.sponsor_pick_title')}
          options={sponsorOptions}
          selectedId={sponsorId}
          meLabel={t('network.sponsor_me')}
          onPick={v => { setSponsorId(v); setSponsorPickerOpen(false) }}
          onClose={() => setSponsorPickerOpen(false)}
        />

        {/* ── Profil ─────────────────────────────────────────────── */}
        <SectionCard icon="📋" titleKey="clients.sections.profile">
          <View style={isWide ? styles.fieldRow : undefined}>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <Input label={`${t('clients.fields.profession')} (${t('common.optional')})`} value={profession} onChangeText={setProfession} />
            </View>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <Input label={`${t('clients.fields.children')} (${t('common.optional')})`} value={children} onChangeText={setChildren} />
            </View>
          </View>
          <View style={isWide ? styles.fieldRow : undefined}>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <Input label={`${t('clients.fields.source')} (${t('common.optional')})`} value={source} onChangeText={setSource} />
            </View>
            <View style={isWide ? styles.fieldHalf : undefined}>
              <Input label={`${t('clients.fields.client_type')} (${t('common.optional')})`} value={clientType} onChangeText={setClientType} />
            </View>
          </View>
          <Input label={`${t('clients.fields.interests')} (${t('common.optional')})`} value={interests} onChangeText={setInterests} placeholder="Nutrition, Sommeil, Stress" />
        </SectionCard>

        {/* ── Santé ──────────────────────────────────────────────── */}
        <SectionCard icon="🩺" titleKey="clients.sections.medical">
          <Text style={styles.medicalDisclaimer}>{t('clients.medical_disclaimer')}</Text>
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>{t('clients.fields.medical_treatment')}</Text>
            <Switch value={medicalTreatment} onValueChange={setMedicalTreatment} trackColor={{ true: colors.primary }} />
          </View>
          {medicalTreatment ? (
            <TextArea label={t('clients.fields.medical_notes')} value={medicalNotes} onChangeText={setMedicalNotes} />
          ) : null}
          <TextArea label={`${t('clients.fields.particularities')} (${t('common.optional')})`} value={particularities} onChangeText={setParticularities} />
        </SectionCard>

        {/* ── Parcours ───────────────────────────────────────────── */}
        <SectionCard icon="🗺" titleKey="clients.sections.development">
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{t('clients.fields.network_potential')}</Text>
            <View style={styles.chipRow}>
              {NETWORK_POTENTIALS.map(np => {
                const active = networkPotential === np
                return (
                  <TouchableOpacity
                    key={np}
                    style={[styles.smallChip, active && styles.smallChipActive]}
                    onPress={() => setNetworkPotential(networkPotential === np ? null : np)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.smallChipText, active && styles.smallChipTextActive]}>
                      {t(`network_potentials.${np}`)}
                    </Text>
                  </TouchableOpacity>
                )
              })}
            </View>
          </View>
        </SectionCard>

        {/* ── doTERRA (module renewals_lrp) ──────────────────────── */}
        {isModuleActive('renewals_lrp') && (
          <SectionCard icon="⭐" titleKey="clients.sections.doterra">
            {/* PROGRAM-BRAND-1 — numéros de membre, % de fidélité et notes se gèrent désormais par
                marque et par programme sur la fiche contact (Profil). L'ancien numéro unique reste
                modifiable ici seulement tant qu'il n'a pas été attribué à une marque. */}
            <Text style={styles.lrpMovedHint}>{t('clients.loyalty_moved_hint')}</Text>
            {doterraId ? (
              <Input label={t('clients.fields.legacy_member_number')} value={doterraId} onChangeText={setDoterraId} />
            ) : null}

            {/* LRP-4 — statut/fréquence/dates du programme récurrent ne se gèrent plus depuis ce
                formulaire : recurring_programs (créé/géré depuis une commande ou la fiche
                contact, "Voir le programme") est désormais la source de vérité. Les anciens
                champs clients.lrp_status, next_lrp_date, lrp_frequency_value, lrp_frequency_unit
                et lrp_start_date restent en base (historique, LRP-4 §27) mais ne sont plus
                modifiables ici pour éviter de laisser croire qu'ils pilotent encore les
                alertes/dashboard/réseau. */}
            <Text style={styles.lrpMovedHint}>{t('clients.lrp_program_moved_hint', { name: getLrpName() })}</Text>
            {recurringProgramIds.length > 0 ? (
              <TouchableOpacity
                onPress={() => router.push(
                  recurringProgramIds.length === 1
                    ? `/(app)/recurring-programs/${recurringProgramIds[0]}` as any
                    : `/(app)/clients/${id}` as any
                )}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Text style={styles.lrpMovedLink}>{t('clients.lrp_program_moved_cta', { name: getLrpName() })}</Text>
              </TouchableOpacity>
            ) : null}

          </SectionCard>
        )}

        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
        <Button label={t('common.save')} onPress={handleSave} loading={saving} />

        {/* ── Zone de danger ────────────────────────────────────── */}
        <View style={styles.dangerZone}>
          {confirmDel ? (
            <View style={styles.confirmRow}>
              <Text style={styles.confirmText}>{t('common.confirm_delete')}</Text>
              <View style={styles.confirmBtns}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setConfirmDel(false)}>
                  <Text style={styles.cancelBtnText}>{t('common.cancel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.deleteBtn} onPress={handleDelete} disabled={saving}>
                  <Text style={styles.deleteBtnText}>{t('common.delete')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity style={styles.deleteTrigger} onPress={() => setConfirmDel(true)}>
              <Text style={styles.deleteTriggerText}>🗑 {t('common.delete')} {client?.full_name}</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={{ height: 32 }} />
      </ScrollView>
    </>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  loader:      { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bgDim },
  container:   { flex: 1, backgroundColor: colors.bgDim },
  content:     { padding: 16, gap: 18, paddingBottom: 40 },
  contentWide: { maxWidth: 720, alignSelf: 'center', width: '100%', paddingHorizontal: 24 },
  fieldRow:    { flexDirection: 'row', gap: 12 },
  fieldHalf:   { flex: 1 },

  // ── Section card ────────────────────────────────────────────────────────────
  card: {
    backgroundColor: colors.card,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    boxShadow: [{ offsetX: 0, offsetY: 3, blurRadius: 10, color: 'rgba(0, 0, 0, 0.08)' }],
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  cardIconBadge: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  cardIcon:  { fontSize: 13 },
  cardTitle: { fontSize: 11, fontFamily: fonts.bold, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.8 },
  cardBody:  { padding: 16, gap: 12 },

  // ── Name preview ─────────────────────────────────────────────────────────────
  namePreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primaryLight,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  namePreviewLabel: { fontSize: 12, fontFamily: fonts.medium, color: colors.primary, opacity: 0.75 },
  namePreviewValue: { fontSize: 16, fontFamily: fonts.bold, color: colors.primary },

  // ── Chips ────────────────────────────────────────────────────────────────────
  chipRow:      { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  healthPill:      { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9999 },
  healthPillText:  { fontSize: 12, fontFamily: fonts.semibold },

  // ── Field group + small chips ─────────────────────────────────────────────────
  fieldGroup:  { gap: 8 },
  fieldLabel:  { fontSize: 11, fontFamily: fonts.bold, color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.6 },
  lrpMovedHint: { fontSize: 12, fontFamily: fonts.body, color: colors.textSecondary, fontStyle: 'italic' },
  lrpMovedLink: { fontSize: 12, fontFamily: fonts.semibold, color: colors.primary, marginTop: 4 },
  tzLabel:     { fontSize: 14, fontFamily: fonts.medium, color: colors.text },
  sponsorBtn:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, backgroundColor: colors.card },
  sponsorBtnText: { fontSize: 14, fontFamily: fonts.medium, color: colors.text },
  sponsorBtnChevron: { fontSize: 18, color: colors.textTertiary },
  sponsorHint: { fontSize: 12, fontFamily: fonts.body, color: colors.textSecondary },
  statusGroupLabel: { fontSize: 11.5, fontFamily: fonts.medium, color: colors.textSecondary },
  brandStatusRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  brandStatusName: { flexDirection: 'row', alignItems: 'center', gap: 6, width: 110 },
  brandStatusText: { flexShrink: 1, fontSize: 13, fontFamily: fonts.semibold, color: colors.text },
  smallChip:   { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  smallChipActive:      { backgroundColor: colors.primaryLight, borderColor: colors.primary },
  smallChipIcon:        { fontSize: 13 },
  smallChipText:        { fontSize: 12, fontFamily: fonts.medium, color: colors.textSecondary },
  smallChipTextActive:  { color: colors.primary, fontFamily: fonts.semibold },

  // ── Switch ────────────────────────────────────────────────────────────────────
  switchRow:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  switchLabel: { fontSize: 15, fontFamily: fonts.medium, color: colors.text, flex: 1 },
  medicalDisclaimer: { fontSize: 12, fontFamily: fonts.body, color: colors.textTertiary, lineHeight: 17, marginBottom: 10 },
  consentDate: { fontSize: 12, fontFamily: fonts.body, color: colors.textTertiary, marginTop: -2, marginBottom: 4 },

  // ── Error ─────────────────────────────────────────────────────────────────────
  error: { fontSize: 14, color: colors.danger, textAlign: 'center', padding: 12, backgroundColor: colors.dangerLight, borderRadius: 10 },

  // ── Danger zone ───────────────────────────────────────────────────────────────
  dangerZone:        { marginTop: 8, paddingTop: 20, borderTopWidth: 1, borderTopColor: colors.border },
  deleteTrigger:     { alignItems: 'center', padding: 14 },
  deleteTriggerText: { fontSize: 14, fontFamily: fonts.medium, color: colors.danger },
  confirmRow:        { gap: 12 },
  confirmText:       { fontSize: 14, fontFamily: fonts.body, color: colors.text, textAlign: 'center' },
  confirmBtns:       { flexDirection: 'row', gap: 10 },
  cancelBtn:         { flex: 1, paddingVertical: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.border, alignItems: 'center' },
  cancelBtnText:     { fontSize: 14, fontFamily: fonts.semibold, color: colors.text },
  deleteBtn:         { flex: 1, paddingVertical: 12, borderRadius: 8, backgroundColor: colors.danger, alignItems: 'center' },
  deleteBtnText:     { fontSize: 14, fontFamily: fonts.semibold, color: '#ffffff' },
  })
}
