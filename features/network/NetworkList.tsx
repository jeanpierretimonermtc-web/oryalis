import { useMemo, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import { getRoleColors, getPrimaryRole } from '@/shared/theme/roleColors'
import { LineIcon } from '@/shared/components/ui/LineIcon'
import { useAppConfig } from '@/features/settings/AppConfigProvider'
import { getDaysUntilLrp } from '@/features/clients/clientService'
import { brandRoleLabel } from '@/features/brands/brandRoleLabels'
import type { Brand, NetworkNode, UplineNode } from '@/shared/lib/types'
import { NodeAvatar, activityColor, isPartnerNode, lastContactDays, makeOrgChartStyles } from './NetworkOrgChart'

interface Props {
  roots: NetworkNode[]
  brand: Brand | null
  upline: UplineNode[]
  meLabel: string
  onOpen: (id: string) => void
  onManageUpline: () => void
  onMessage: (node: NetworkNode) => void
  otherBrandsOf: (clientId: string) => string[]
}

// Vue Liste du réseau : même logique que l'arbre (partenaires puis clients, mêmes informations),
// lignée ascendante sur une seule ligne. Clic = fiche ; ▸ = équipe du partenaire.
export function NetworkList({ roots, brand, upline, meLabel, onOpen, onManageUpline, onMessage, otherBrandsOf }: Props) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setExpanded(prev => {
    const next = new Set(prev)
    next.has(id) ? next.delete(id) : next.add(id)
    return next
  })

  return (
    <View style={styles.wrap}>
      <View style={styles.uplineRow}>
        <Text style={styles.uplineText} numberOfLines={2}>
          <Text style={styles.uplineLabel}>{t('network.upline_title')} : </Text>
          {upline.length > 0
            ? upline.map(u => `${u.name}${u.member_id ? ` (#${u.member_id})` : ''}`).join(' → ') + ' → '
            : ''}
          <Text style={styles.uplineMe}>{meLabel}</Text>
        </Text>
        <TouchableOpacity onPress={onManageUpline} hitSlop={8}>
          <Text style={styles.link}>{upline.length > 0 ? t('network.upline_manage') : `+ ${t('network.upline_add')}`}</Text>
        </TouchableOpacity>
      </View>
      <Group nodes={roots} depth={0} brand={brand} expanded={expanded} toggle={toggle} onOpen={onOpen} onMessage={onMessage} otherBrandsOf={otherBrandsOf} styles={styles} />
    </View>
  )
}

function Group({ nodes, depth, brand, expanded, toggle, onOpen, onMessage, otherBrandsOf, styles }: {
  nodes: NetworkNode[]
  depth: number
  brand: Brand | null
  expanded: Set<string>
  toggle: (id: string) => void
  onOpen: (id: string) => void
  onMessage: (node: NetworkNode) => void
  otherBrandsOf: (clientId: string) => string[]
  styles: ReturnType<typeof makeStyles>
}) {
  const { t } = useTranslation()
  const partners = nodes.filter(isPartnerNode)
  const clients = nodes.filter(n => !isPartnerNode(n))
  const rowProps = { depth, brand, expanded, toggle, onOpen, onMessage, otherBrandsOf, styles }
  return (
    <View style={[styles.group, depth > 0 && styles.groupNested]}>
      {partners.length > 0 ? (
        <>
          <Text style={styles.groupTitle}>{t('network.list_partners', { count: partners.length })}</Text>
          {partners.map(n => <Row key={n.id} node={n} {...rowProps} />)}
        </>
      ) : null}
      {clients.length > 0 ? (
        <>
          <Text style={styles.groupTitle}>{t('network.list_clients', { count: clients.length })}</Text>
          {clients.map(n => <Row key={n.id} node={n} {...rowProps} />)}
        </>
      ) : null}
    </View>
  )
}

function Row({ node, depth, brand, expanded, toggle, onOpen, onMessage, otherBrandsOf, styles }: {
  node: NetworkNode
  depth: number
  brand: Brand | null
  expanded: Set<string>
  toggle: (id: string) => void
  onOpen: (id: string) => void
  onMessage: (node: NetworkNode) => void
  otherBrandsOf: (clientId: string) => string[]
  styles: ReturnType<typeof makeStyles>
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const chartStyles = useMemo(() => makeOrgChartStyles(colors), [colors])
  const { getRoleLabel, isModuleActive } = useAppConfig()
  const rc = getRoleColors(getPrimaryRole(node.contact_role), colors)
  const partner = isPartnerNode(node)
  const roleLabel = node.networkRole && brand ? brandRoleLabel(brand, node.networkRole, getRoleLabel) : getRoleLabel(getPrimaryRole(node.contact_role))
  const partnersCount = node.children.filter(isPartnerNode).length
  const clientsCount = node.children.length - partnersCount
  const days = lastContactDays(node)
  const contactText = days === null ? t('network.never_contacted') : days === 0 ? t('network.today_short') : t('network.days_ago_short', { count: days })
  const others = otherBrandsOf(node.id)

  // Abonnement : toujours affiché ; orange ≤ 7 j, bleu au-delà, rouge seulement en retard.
  const showProgram = isModuleActive('renewals_lrp') && node.activeProgramId != null && node.nextOccurrenceDate != null
  const programDays = showProgram ? getDaysUntilLrp(node.nextOccurrenceDate as string) : null
  const programColor = programDays === null ? colors.primary : programDays < 0 ? colors.danger : programDays <= 7 ? colors.warning : colors.primary
  const programText = programDays === null ? null
    : programDays < 0 ? t('network.program_late', { count: -programDays })
    : programDays === 0 ? t('network.program_today')
    : t('network.program_in', { count: programDays })
  const isOpen = expanded.has(node.id)

  return (
    <View>
      <TouchableOpacity style={styles.row} onPress={() => onOpen(node.id)} activeOpacity={0.75} accessibilityRole="button">
        <NodeAvatar name={node.full_name} photoUrl={node.avatar_url} email={node.email} bg={rc.bg} fg={rc.text} styles={chartStyles} />
        <View style={styles.rowBody}>
          <View style={styles.nameLine}>
            <Text style={[styles.name, partner && styles.nameStrong]} numberOfLines={1}>{node.full_name}</Text>
            <View style={[styles.roleBadge, { backgroundColor: rc.bg }]}>
              <Text style={[styles.roleText, { color: rc.text }]} numberOfLines={1}>{roleLabel}</Text>
            </View>
          </View>
          <Text style={styles.meta} numberOfLines={2}>
            <Text style={{ color: activityColor(node, colors) }}>● </Text>
            {contactText}
            {partner && (partnersCount || clientsCount) ? ` · 👥 ${[
              partnersCount ? t('network.count_partners', { count: partnersCount }) : null,
              clientsCount ? t('network.count_clients', { count: clientsCount }) : null,
            ].filter(Boolean).join(', ')}` : ''}
            {programText ? <Text style={{ color: programColor, fontFamily: fonts.semibold }}>{` · 🔄 ${programText}`}</Text> : null}
            {others.length > 0 ? ` · 🔗 ${t('network.also_at', { brands: others.join(', ') })}` : ''}
          </Text>
        </View>
        <TouchableOpacity style={styles.iconBtn} onPress={() => onMessage(node)} hitSlop={8} accessibilityLabel={t('network.send_message')}>
          <LineIcon name="whatsapp" size={18} color={colors.text} />
        </TouchableOpacity>
        {node.children.length > 0 ? (
          <TouchableOpacity style={styles.expandBtn} onPress={() => toggle(node.id)} hitSlop={8} accessibilityLabel={t('network.show_team')}>
            <Text style={styles.expandText}>{isOpen ? '▾' : '▸'} {node.children.length}</Text>
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>
      {isOpen && node.children.length > 0 ? (
        <Group nodes={node.children} depth={depth + 1} brand={brand} expanded={expanded} toggle={toggle} onOpen={onOpen} onMessage={onMessage} otherBrandsOf={otherBrandsOf} styles={styles} />
      ) : null}
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { paddingHorizontal: 12, gap: 6 },
    uplineRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    uplineText: { flex: 1, fontSize: 12.5, fontFamily: fonts.body, color: colors.textSecondary },
    uplineLabel: { fontFamily: fonts.semibold, color: colors.text },
    uplineMe: { fontFamily: fonts.bold, color: colors.primary },
    link: { fontSize: 12.5, fontFamily: fonts.semibold, color: colors.primary },
    group: { gap: 4 },
    groupNested: { marginLeft: 22, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: colors.border },
    groupTitle: { fontSize: 11, fontFamily: fonts.bold, color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 8, marginBottom: 2, paddingHorizontal: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
    rowBody: { flex: 1, minWidth: 0, gap: 2 },
    nameLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    name: { flexShrink: 1, fontSize: 14, fontFamily: fonts.medium, color: colors.text },
    nameStrong: { fontFamily: fonts.bold },
    roleBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, flexShrink: 0 },
    roleText: { fontSize: 10.5, fontFamily: fonts.bold },
    meta: { fontSize: 12, fontFamily: fonts.body, color: colors.textSecondary },
    iconBtn: { padding: 4 },
    expandBtn: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    expandText: { fontSize: 12, fontFamily: fonts.semibold, color: colors.textSecondary },
  })
}
