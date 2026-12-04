import { useCallback, useEffect, useState } from 'react'
import type { UserLink } from '@/shared/lib/types'
import { fetchMyLinks, saveMyLinks, setLandingLeads, rotateLandingLeadCode, LinksUnavailableError } from './linkService'
import type { LinkDraft } from './linkService'

export function useMyLinks() {
  const [links, setLinks] = useState<UserLink[]>([])
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      setLinks(await fetchMyLinks())
      setUnavailable(false)
    } catch (e) {
      if (e instanceof LinksUnavailableError) setUnavailable(true)
      else { console.error('[links.fetch]', e); setError(true) }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const save = useCallback(async (drafts: LinkDraft[]) => {
    await saveMyLinks(links, drafts)
    await refresh()
  }, [links, refresh])

  const toggleLandingLeads = useCallback(async (link: UserLink, enabled: boolean) => {
    await setLandingLeads(link, enabled)
    await refresh()
  }, [refresh])

  const regenerateLeadCode = useCallback(async (linkId: string) => {
    await rotateLandingLeadCode(linkId)
    await refresh()
  }, [refresh])

  return { links, loading, unavailable, error, refresh, save, toggleLandingLeads, regenerateLeadCode }
}
