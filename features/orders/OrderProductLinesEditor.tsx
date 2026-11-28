import { useMemo, useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import type { ThemeColors } from '@/shared/theme/colors'
import { fonts } from '@/shared/theme/fonts'
import type { OrderProduct } from '@/shared/lib/types'
import { CatalogProductPicker } from '@/features/catalogs/CatalogProductPicker'
import type { CatalogPickerResult } from '@/features/catalogs/CatalogProductPicker'
import { generateOrderItemId } from './orderItemService'
import { computeOrderProductsTotal } from './orderService'

// Lignes de produits d'une nouvelle commande : produits du catalogue (prix repris) ou libres.
export function OrderProductLinesEditor({ lines, onChange, firstOnlyIds, onToggleFirstOnly }: {
  lines: OrderProduct[]
  onChange: (lines: OrderProduct[]) => void
  // Abonnement : lignes à ne pas reprendre les mois suivants (test, kit d'adhésion…).
  firstOnlyIds?: Set<string>
  onToggleFirstOnly?: (lineId: string) => void
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => makeStyles(colors), [colors])
  const [pickerOpen, setPickerOpen] = useState(false)

  const updateLine = (index: number, patch: Partial<OrderProduct>) =>
    onChange(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)))
  const removeLine = (index: number) => onChange(lines.filter((_, i) => i !== index))

  function addCatalogLine(result: CatalogPickerResult) {
    const existing = lines.findIndex(line => line.product_id === result.productId)
    if (existing >= 0) updateLine(existing, { qty: lines[existing].qty + 1 })
    else onChange([...lines, { id: generateOrderItemId(), product_id: result.productId, name: result.productName, qty: 1, price: result.retailPriceEur ?? undefined }])
    setPickerOpen(false)
  }

  return (
    <View style={styles.block}>
      {lines.map((line, i) => (
        <View key={line.id ?? i} style={styles.lineWrap}>
        <View style={styles.lineRow}>
          <TextInput
            style={[styles.lineInput, styles.nameInput]}
            value={line.name}
            onChangeText={v => updateLine(i, { name: v })}
            placeholder={t('appointments.outcome_sale_product_placeholder')}
            placeholderTextColor={colors.textTertiary}
            editable={!line.product_id}
          />
          <TextInput
            style={[styles.lineInput, styles.qtyInput]}
            value={line.qty > 0 ? String(line.qty) : ''}
            onChangeText={v => updateLine(i, { qty: parseInt(v.replace(/\D/g, ''), 10) || 0 })}
            keyboardType="number-pad"
            accessibilityLabel={t('orders.line_qty')}
          />
          <TextInput
            style={[styles.lineInput, styles.priceInput]}
            value={line.price != null ? String(line.price) : ''}
            onChangeText={v => {
              const n = parseFloat(v.replace(',', '.'))
              updateLine(i, { price: v.trim() === '' ? undefined : (Number.isFinite(n) && n >= 0 ? n : line.price) })
            }}
            placeholder={t('catalog.price_not_set')}
            placeholderTextColor={colors.textTertiary}
            keyboardType="decimal-pad"
            accessibilityLabel={t('orders.line_price')}
          />
          <TouchableOpacity onPress={() => removeLine(i)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={t('common.delete')}>
            <X size={16} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>
        {onToggleFirstOnly && line.id ? (
          <TouchableOpacity style={styles.recurChip} onPress={() => onToggleFirstOnly(line.id!)} activeOpacity={0.75}>
            <Text style={[styles.recurChipText, firstOnlyIds?.has(line.id) && styles.recurChipTextFirst]}>
              {firstOnlyIds?.has(line.id) ? `1️⃣ ${t('orders.first_month_only')}` : `🔁 ${t('orders.every_month')}`}
            </Text>
          </TouchableOpacity>
        ) : null}
        </View>
      ))}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.addBtn} onPress={() => setPickerOpen(true)} activeOpacity={0.8}>
          <Text style={styles.addBtnText}>{t('appointments.outcome_sale_add_catalog')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.addBtn} onPress={() => onChange([...lines, { id: generateOrderItemId(), name: '', qty: 1 }])} activeOpacity={0.8}>
          <Text style={styles.addBtnText}>{t('appointments.outcome_sale_add_free')}</Text>
        </TouchableOpacity>
      </View>
      {lines.length > 0 ? (
        <Text style={styles.total}>{t('appointments.order_total_label')} : {computeOrderProductsTotal(lines).toFixed(2)} €</Text>
      ) : null}
      {pickerOpen ? <CatalogProductPicker onSelect={addCatalogLine} onClose={() => setPickerOpen(false)} /> : null}
    </View>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    block: { gap: 8 },
    lineWrap: { gap: 4 },
    lineRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    recurChip: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    recurChipText: { fontSize: 11.5, fontFamily: fonts.semibold, color: colors.textSecondary },
    recurChipTextFirst: { color: colors.warning },
    lineInput: {
      borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8,
      fontSize: 14, fontFamily: fonts.body, color: colors.text, backgroundColor: colors.card,
    },
    nameInput: { flex: 1, minWidth: 0 },
    qtyInput: { width: 48, textAlign: 'center' },
    priceInput: { width: 84 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    addBtn: { borderWidth: 1, borderColor: colors.primary, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
    addBtnText: { fontSize: 13, fontFamily: fonts.semibold, color: colors.primary },
    total: { fontSize: 14, fontFamily: fonts.semibold, color: colors.text },
  })
}
