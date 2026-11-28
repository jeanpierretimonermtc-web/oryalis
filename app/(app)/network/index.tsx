import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, useWindowDimensions } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router, Stack, useFocusEffect } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/AuthProvider'
import { useNetworkTree } from '@/features/network/useNetwork'
import { useUpline } from '@/features/network/useUpline'
import { useAppConfig } from '@/features/settings/AppConfigProvider'
import { useProfileData } from '@/features/settings/useProfileData'
import { MessageModal } from '@/shared/components/ui/MessageModal'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import type { NetworkNode, Client } from '@/shared/lib/types'
import { NetworkOrgChart, isPartnerNode } from '@/features/network/NetworkOrgChart'
import { NetworkList } from '@/features/network/NetworkList'
import { brandPalette } from '@/features/brands/brandColors'
import type { BrandNetwork } from '@/features/network/networkService'
import { BrandAvatar } from '@/features/brands/BrandPill'
import { brandRoleLabel } from '@/features/brands/brandRoleLabels'


type RoleFilter = 'all' | 'network' | 'customers'
type ViewMode = 'tree' | 'list'
const VIEW_MODE_KEY = 'oryalis.networkViewMode'

// ── Helpers ───────────────────────────────────────────────────────────────────


function filterTree(nodes: NetworkNode[], filter: RoleFilter): NetworkNode[] {
  if (filter === 'all') return nodes
  return nodes
    .map(node => ({
      ...node,
      children: filterTree(node.children, filter),
    }))
    .filter(node => {
      if (filter === 'network') return isPartnerNode(node)
      if (filter === 'customers') return !isPartnerNode(node)
      return true
    })
}

// ── Screen ────────────────────────────────────────────────────────────────────

type BrandTab = 'all' | string
const NO_BRAND_TAB = '__none__'

function networkKey(n: BrandNetwork): string {
  return n.brand?.id ?? NO_BRAND_TAB
}

function flattenAll(nodes: NetworkNode[]): NetworkNode[] {
  return nodes.flatMap(n => [n, ...flattenAll(n.children)])
}

export default function NetworkScreen() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const { session } = useAuth()
  const { networks, loading, error, reload } = useNetworkTree()
  const { nodes: uplineNodes, reload: reloadUpline } = useUpline()
  // Retour sur l'écran (après "Modifier" un contact ou la ligne ascendante) : données à jour.
  const focusedOnce = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focusedOnce.current) { focusedOnce.current = true; return }
    reload()
    reloadUpline()
  }, [reload, reloadUpline]))

  const [roleFilter,    setRoleFilter]    = useState<RoleFilter>('all')
  const [brandTab,      setBrandTab]      = useState<BrandTab>('all')
  const [messageTarget, setMessageTarget] = useState<NetworkNode | null>(null)
  // NETWORK-TREE-1 — organigramme par défaut sur grand écran, liste sur téléphone ; choix retenu.
  const { width } = useWindowDimensions()
  const [viewMode, setViewMode] = useState<ViewMode>(width >= 768 ? 'tree' : 'list')
  useEffect(() => {
    AsyncStorage.getItem(VIEW_MODE_KEY).then(v => { if (v === 'tree' || v === 'list') setViewMode(v) }).catch(() => {})
  }, [])
  function changeViewMode(mode: ViewMode) {
    setViewMode(mode)
    AsyncStorage.setItem(VIEW_MODE_KEY, mode).catch(() => {})
  }

  const { getRoleLabel } = useAppConfig()
  const { data: profileData } = useProfileData()
  const advisorName = session?.user?.user_metadata?.full_name ?? session?.user?.email ?? ''
  const firstName   = advisorName.split(' ')[0] || advisorName

  // BRAND-NETWORK-1 — un réseau par marque ; "Toutes" les empile.
  const tabKeys = networks.map(networkKey)
  const activeTab = brandTab !== 'all' && !tabKeys.includes(brandTab) ? 'all' : brandTab
  const shown = useMemo(
    () => networks
      .filter(n => activeTab === 'all' || networkKey(n) === activeTab)
      .map(n => ({ ...n, roots: filterTree(n.roots, roleFilter) })),
    [networks, activeTab, roleFilter],
  )

  // Ligne ascendante d'une marque ; une personne sans marque reste visible partout tant
  // qu'elle n'est pas attribuée à une marque (écran "Gérer").
  const uplineFor = useCallback((brandId: string | null) =>
    [...uplineNodes]
      .filter(u => brandId === null ? u.brand_id === null : (u.brand_id === brandId || u.brand_id === null))
      .sort((a, b) => b.position - a.position),
  [uplineNodes])

  // Chiffres : « actifs » = contactés depuis moins de 30 jours (dernier contact).
  const computeStats = (nodes: NetworkNode[]) => {
    const unique = new Map<string, NetworkNode>()
    for (const node of nodes) if (!unique.has(node.id) || isPartnerNode(node)) unique.set(node.id, node)
    const all = [...unique.values()]
    const cutoff = Date.now() - 30 * 86400000
    const partners = all.filter(isPartnerNode).length
    return {
      total: all.length,
      partners,
      clients: all.length - partners,
      active: all.filter(n => n.last_interaction_at && new Date(n.last_interaction_at).getTime() >= cutoff).length,
      subscriptions: all.filter(n => n.activeProgramId).length,
    }
  }
  const stats = useMemo(
    () => computeStats(networks.filter(nw => activeTab === 'all' || networkKey(nw) === activeTab).flatMap(n => flattenAll(n.roots))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [networks, activeTab],
  )
  // Marques de chaque contact : repère « aussi chez … » sur les cartes.
  const brandsByClient = useMemo(() => {
    const map = new Map<string, Set<string>>()
    for (const n of networks) {
      if (!n.brand) continue
      for (const node of flattenAll(n.roots)) {
        if (!map.has(node.id)) map.set(node.id, new Set())
        map.get(node.id)!.add(n.brand.name)
      }
    }
    return map
  }, [networks])
  const otherBrandsFor = (brandName: string | null) => (clientId: string) =>
    [...(brandsByClient.get(clientId) ?? [])].filter(name => name !== brandName)

  const hasContent = shown.some(n => n.roots.length > 0)
  // Grand écran, plusieurs marques affichées : réseaux côte à côte.
  const sideBySide = width >= 1200 && viewMode === 'tree' && shown.filter(n => n.roots.length > 0).length > 1
  const openUpline = (brandId: string | null) =>
    router.push({ pathname: '/(app)/network/upline', params: brandId ? { brandId } : {} } as any)

  const FILTERS: { key: RoleFilter; label: string }[] = [
    { key: 'all',       label: t('network.filter_all')       },
    { key: 'network',   label: t('network.filter_network')   },
    { key: 'customers', label: t('network.filter_customers') },
  ]

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.container}>

        {/* ── Header ──────────────────────────────────────── */}
        <View style={styles.header}>
          <Text style={styles.eyebrow}>{t('network.header_eyebrow')}</Text>
          <Text style={styles.title}>{t('network.title')}</Text>
          <Text style={styles.subtitle}>{t('network.subtitle')}</Text>

          {networks.length > 1 ? (
            <View style={styles.brandTabs}>
              {['all', ...tabKeys].map(key => {
                const n = networks.find(nw => networkKey(nw) === key)
                const active = activeTab === key
                return (
                  <TouchableOpacity
                    key={key}
                    style={[styles.brandTab, active && styles.brandTabActive]}
                    onPress={() => setBrandTab(key)}
                    activeOpacity={0.75}
                  >
                    {n?.brand ? <BrandAvatar brand={n.brand} size={18} /> : null}
                    <Text style={[styles.brandTabText, active && styles.brandTabTextActive]}>
                      {key === 'all' ? t('network.brand_all') : n?.brand?.name ?? t('network.no_brand')}
                    </Text>
                  </TouchableOpacity>
                )
              })}
            </View>
          ) : null}

          {stats.total > 0 && activeTab === 'all' && networks.length > 1 ? (
            <Text style={styles.statsScope}>{t('network.stats_all_brands')}</Text>
          ) : null}
          {stats.total > 0 && (
            <View style={styles.statsRow}>
              <View style={styles.statChip}>
                <Text style={styles.statNum}>{stats.clients}</Text>
                <Text style={styles.statLabel}>{t('network.stat_clients', { count: stats.clients })}</Text>
              </View>
              <View style={styles.statChip}>
                <Text style={[styles.statNum, { color: colors.secondary }]}>{stats.partners}</Text>
                <Text style={styles.statLabel}>{t('network.stat_partners', { count: stats.partners })}</Text>
              </View>
              <View style={styles.statChip}>
                <Text style={[styles.statNum, { color: colors.success }]}>{stats.active}</Text>
                <Text style={styles.statLabel}>{t('network.stat_active')}</Text>
              </View>
              <View style={styles.statChip}>
                <Text style={[styles.statNum, { color: colors.tertiary }]}>{stats.subscriptions}</Text>
                <Text style={styles.statLabel}>{t('network.stat_subscriptions', { count: stats.subscriptions })}</Text>
              </View>
            </View>
          )}

          {stats.total > 0 && (
            <View style={styles.filterBar}>
              <View style={styles.filterRow}>
                {FILTERS.map(f => (
                  <TouchableOpacity
                    key={f.key}
                    style={[styles.filterChip, roleFilter === f.key && styles.filterChipActive]}
                    onPress={() => setRoleFilter(f.key)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.filterText, roleFilter === f.key && styles.filterTextActive]}>
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={styles.viewToggle}>
                {(['tree', 'list'] as ViewMode[]).map(m => (
                  <TouchableOpacity
                    key={m}
                    style={[styles.viewToggleBtn, viewMode === m && styles.viewToggleBtnActive]}
                    onPress={() => changeViewMode(m)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.viewToggleText, viewMode === m && styles.viewToggleTextActive]}>
                      {m === 'tree' ? `🌳 ${t('network.view_tree')}` : `☰ ${t('network.view_list')}`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
        </View>

        {/* ── Legend ──────────────────────────────────────── */}
        {hasContent && (
          <View style={styles.legend}>
            <Text style={styles.legendTitle}>{t('network.legend_title')}</Text>
            <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: colors.success }]} /><Text style={styles.legendLabel}>{t('network.legend_recent')}</Text></View>
            <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: colors.warning }]} /><Text style={styles.legendLabel}>{t('network.legend_mid')}</Text></View>
            <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: colors.danger  }]} /><Text style={styles.legendLabel}>{t('network.legend_old')}</Text></View>
            <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: colors.textTertiary }]} /><Text style={styles.legendLabel}>{t('network.legend_never')}</Text></View>
            <Text style={styles.legendHint}>
              {viewMode === 'tree' ? t('network.tree_hint') : t('network.list_hint')}
            </Text>
          </View>
        )}

        {/* ── Content ─────────────────────────────────────── */}
        {loading ? (
          <ActivityIndicator style={styles.loader} color={colors.primary} />
        ) : error ? (
          <Text style={styles.errorText}>{error}</Text>
        ) : !hasContent ? (
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>🌐</Text>
            <Text style={styles.emptyTitle}>{t('network.empty')}</Text>
            <Text style={styles.emptySub}>{t('network.empty_sub')}</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={[styles.list, sideBySide && styles.listSideBySide]} showsVerticalScrollIndicator={false}>
            {shown.filter(n => n.roots.length > 0).map(n => {
              const brandStats = computeStats(flattenAll(n.roots))
              return (
              <View key={networkKey(n)} style={[styles.brandSection, styles.brandSectionCard, { borderLeftColor: n.brand ? brandPalette(n.brand).text : colors.primary }, sideBySide && styles.brandSectionSide]}>
                <View style={[styles.brandSectionHeader, styles.brandSectionHeaderTinted, { backgroundColor: n.brand ? brandPalette(n.brand).bg : colors.primaryLight }]}>
                  {n.brand ? <BrandAvatar brand={n.brand} size={22} /> : null}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.brandSectionTitle}>
                      {n.brand ? t('network.brand_network', { brand: n.brand.name }) : t('network.no_brand')}
                    </Text>
                    <Text style={styles.brandSectionStats} numberOfLines={2}>
                      {[
                        t('network.stat_clients_inline', { count: brandStats.clients }),
                        t('network.stat_partners_inline', { count: brandStats.partners, label: n.brand ? brandRoleLabel(n.brand, 'partner', getRoleLabel).toLowerCase() : t('network.partner_word') }),
                        t('network.stat_active_inline', { count: brandStats.active }),
                        brandStats.subscriptions ? t('network.stat_subscriptions_inline', { count: brandStats.subscriptions }) : null,
                      ].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </View>
                {viewMode === 'tree' ? (
                  <NetworkOrgChart
                    roots={n.roots}
                    meLabel={firstName || t('network.you')}
                    upline={uplineFor(n.brand?.id ?? null)}
                    onOpen={cid => router.push(`/(app)/clients/${cid}` as any)}
                    onManageUpline={() => openUpline(n.brand?.id ?? null)}
                    brand={n.brand}
                    otherBrandsOf={otherBrandsFor(n.brand?.name ?? null)}
                    mePhotoUrl={profileData.avatar_url || null}
                    meEmail={session?.user?.email ?? null}
                  />
                ) : (
                  <NetworkList
                    roots={n.roots}
                    brand={n.brand}
                    upline={uplineFor(n.brand?.id ?? null)}
                    meLabel={firstName ? `${firstName} · ${t('network.you_short')}` : t('network.you_short')}
                    onOpen={cid => router.push(`/(app)/clients/${cid}` as any)}
                    onManageUpline={() => openUpline(n.brand?.id ?? null)}
                    onMessage={setMessageTarget}
                    otherBrandsOf={otherBrandsFor(n.brand?.name ?? null)}
                  />
                )}
              </View>
              )
            })}
          </ScrollView>
        )}
      </View>

      {/* Message modal */}
      <MessageModal
        visible={!!messageTarget}
        onClose={() => setMessageTarget(null)}
        client={messageTarget as unknown as Client}
        advisorName={advisorName}
        enableEmail
      />
    </>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },

  header:    { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 8, gap: 4 },
  eyebrow:   { fontSize: 11, fontFamily: fonts.bold, color: colors.primary, textTransform: 'uppercase', letterSpacing: 1.2 },
  title:     { fontSize: 30, fontFamily: fonts.display, color: colors.text, letterSpacing: -0.6, lineHeight: 36 },
  subtitle:  { fontSize: 14, fontFamily: fonts.body, color: colors.textSecondary, marginBottom: 6 },

  statsRow:  { flexDirection: 'row', gap: 10, marginTop: 4, marginBottom: 10 },
  statChip:  { flex: 1, backgroundColor: colors.card, borderRadius: 10, padding: 10, alignItems: 'center', borderWidth: 1, borderColor: colors.border },
  statNum:   { fontSize: 22, fontFamily: fonts.display, color: colors.text },
  statLabel: { fontSize: 10, fontFamily: fonts.medium, color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 1 },

  filterBar:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  filterRow:     { flexDirection: 'row', gap: 8 },
  viewToggle:    { flexDirection: 'row', borderRadius: 10, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  viewToggleBtn: { paddingHorizontal: 12, paddingVertical: 7, backgroundColor: colors.card },
  viewToggleBtnActive: { backgroundColor: colors.primaryLight },
  viewToggleText: { fontSize: 12.5, fontFamily: fonts.medium, color: colors.textSecondary },
  viewToggleTextActive: { color: colors.primary, fontFamily: fonts.semibold },
  filterChip:    { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, borderWidth: 1.5, borderColor: colors.border },
  filterChipActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  filterText:    { fontSize: 13, fontFamily: fonts.medium, color: colors.textSecondary },
  filterTextActive: { color: colors.primary, fontFamily: fonts.semibold },

  legend:      { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  legendItem:  { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot:   { width: 8, height: 8, borderRadius: 4 },
  legendLabel: { fontSize: 11, fontFamily: fonts.medium, color: colors.textTertiary },
  legendHint:  { flex: 1, fontSize: 10, fontFamily: fonts.body, color: colors.textTertiary, textAlign: 'right' },

  list:      { paddingBottom: 80 },
  brandTabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4, marginBottom: 8 },
  brandTab:  { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  brandTabActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  brandTabText: { fontSize: 13, fontFamily: fonts.medium, color: colors.textSecondary },
  brandTabTextActive: { color: colors.primary, fontFamily: fonts.semibold },
  brandSection: { paddingBottom: 12 },
  brandSectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
  brandSectionTitle: { fontSize: 15, fontFamily: fonts.semibold, color: colors.text },
  brandSectionStats: { fontSize: 12.5, fontFamily: fonts.body, color: colors.textSecondary, marginTop: 1 },
  listSideBySide: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 8 },
  // Une carte par marque, liseré et en-tête teintés à la couleur de la marque.
  brandSectionCard: { marginHorizontal: 12, marginTop: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.border, borderLeftWidth: 5, backgroundColor: colors.card, overflow: 'hidden' },
  brandSectionHeaderTinted: { paddingTop: 12, paddingBottom: 10, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: colors.border },
  brandSectionSide: { flex: 1, minWidth: 0, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, marginTop: 12 },
  statsScope: { fontSize: 11, fontFamily: fonts.bold, color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 4 },
  legendTitle: { fontSize: 11, fontFamily: fonts.semibold, color: colors.textSecondary },

  // ── Upline ──────────────────────────────────────────────────────────────────
  uplineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
  },
  uplineTitle:     { fontSize: 11, fontFamily: fonts.bold, color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.8 },
  uplineManageBtn: { fontSize: 12, fontFamily: fonts.semibold, color: colors.primary },
  uplineEmpty: {
    marginHorizontal: 16,
    marginBottom: 4,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed' as const,
    borderColor: colors.border,
    alignItems: 'center',
  },
  uplineEmptyText: { fontSize: 13, fontFamily: fonts.medium, color: colors.textTertiary },
  uplineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    position: 'relative',
  },
  uplineLine: {
    position: 'absolute',
    left: 20,
    bottom: -10,
    width: 2,
    height: 20,
    backgroundColor: colors.border,
  },
  uplineMemberId: { fontSize: 11, fontFamily: fonts.body, color: colors.textTertiary },

  // ── Moi ─────────────────────────────────────────────────────────────────────
  youRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: colors.primaryLight,
    position: 'relative',
  },

  // ── Séparateur downline ──────────────────────────────────────────────────────
  downlineDivider: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  downlineDividerText: { fontSize: 11, fontFamily: fonts.bold, color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.8 },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingRight: 12,
    backgroundColor: colors.bg,
    minHeight: 46,
  },

  connector: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1.5,
    backgroundColor: colors.border,
  },

  chevronWrap: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  chevron:     { fontSize: 9, fontFamily: fonts.bold },

  dot:  { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },

  name:       { flex: 1, fontSize: 14, fontFamily: fonts.medium, color: colors.text },
  nameStrong: { fontFamily: fonts.bold },

  lrpBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, flexShrink: 0 },
  lrpText:  { fontSize: 10, fontFamily: fonts.bold },

  countChip:  { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  countText:  { fontSize: 11, fontFamily: fonts.semibold },

  roleBadge:  { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, flexShrink: 0 },
  roleText:   { fontSize: 10, fontFamily: fonts.bold },

  msgBtn:  { padding: 4, flexShrink: 0 },
  msgIcon: { fontSize: 16 },

  separator: { height: 1, backgroundColor: colors.border, marginLeft: 16 },

  loader:    { marginTop: 48 },
  errorText: { margin: 24, fontSize: 14, color: colors.danger, fontFamily: fonts.body, textAlign: 'center' },

  emptyWrap:  { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40, gap: 12 },
  emptyEmoji: { fontSize: 48 },
  emptyTitle: { fontSize: 18, fontFamily: fonts.semibold, color: colors.text, textAlign: 'center' },
  emptySub:   { fontSize: 13, fontFamily: fonts.body, color: colors.textSecondary, textAlign: 'center', lineHeight: 20 },
  })
}
