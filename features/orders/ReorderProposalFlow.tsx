import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MessageModal } from '@/shared/components/ui/MessageModal'
import type { ExternalShareChannel } from '@/shared/components/ui/MessageModal'
import type { MessageTemplate } from '@/features/messages/templates'
import type { Client } from '@/shared/lib/types'
import { buildReorderMessage, recordReorderProposal, reorderMessageLanguage } from './reorderProposal'
import type { ReorderProduct } from './reorderProposal'

type FlowClient = Pick<Client, 'id' | 'first_name' | 'full_name' | 'next_lrp_date' | 'phone' | 'email' | 'language'> & Partial<Pick<Client, 'timezone'>>

// Proposer de recommander : message prêt (langue du contact), envoyé par WhatsApp, SMS ou e-mail,
// puis enregistré comme échange « envoyé » une fois confirmé.
export function ReorderProposalFlow({ client, products, userId, advisorName, onClose, onSaved }: {
  client: FlowClient
  products: ReorderProduct[]
  userId: string
  advisorName: string
  onClose: () => void
  onSaved: () => void
}) {
  const { t, i18n } = useTranslation()
  const channelRef = useRef<ExternalShareChannel>(client.phone ? 'whatsapp' : 'email')
  const messageRef = useRef<string | null>(null)
  const confirmingRef = useRef(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const firstName = client.first_name || client.full_name.split(' ')[0]
  const productNames = products.map(p => p.name).join(', ')
  const language = reorderMessageLanguage(client.language, i18n.language)
  const tMessage = useMemo(() => i18n.getFixedT(language), [i18n, language])
  const template = useMemo<MessageTemplate>(() => ({
    id: `reorder-${client.id}`,
    category: 'suivi',
    channel: 'all',
    name: t('reorder.title'),
    body: buildReorderMessage(tMessage, language, products, firstName, advisorName),
  }), [client.id, tMessage, language, products, firstName, advisorName, t])

  async function confirmSent() {
    try {
      await recordReorderProposal(userId, client.id, channelRef.current, t('reorder.subject', { products: productNames }), messageRef.current)
      onSaved()
    } catch (e) {
      console.error('[recordReorderProposal]', e)
      confirmingRef.current = false
      setErrorMsg(t('common.error'))
    }
  }

  return (
    <MessageModal
      visible
      onClose={() => { if (!confirmingRef.current) onClose() }}
      client={client}
      advisorName={advisorName}
      initialTemplate={template}
      title={errorMsg ?? t('reorder.title')}
      editable
      enableEmail
      lockTemplate
      preferredChannel={channelRef.current}
      emailSubject={tMessage('reorder.email_subject')}
      onExternalShareInitiated={payload => {
        channelRef.current = payload.channel
        messageRef.current = payload.message
      }}
      doneAction={{
        label: t('followups.message_sent'),
        onPress: () => { confirmingRef.current = true; confirmSent() },
      }}
    />
  )
}
