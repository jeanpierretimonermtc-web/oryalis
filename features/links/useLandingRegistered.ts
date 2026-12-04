import { useEffect, useState } from 'react'
import { isLandingRegistered } from './linkService'

// La landing de ce domaine est-elle déclarée par l'owner (connexion automatique) ? null = en cours.
export function useLandingRegistered(host: string | null | undefined) {
  const [registered, setRegistered] = useState<boolean | null>(null)
  useEffect(() => {
    if (!host) { setRegistered(false); return }
    let cancelled = false
    setRegistered(null)
    isLandingRegistered(host)
      .then(v => { if (!cancelled) setRegistered(v) })
      .catch(e => { console.error('[landingRegistered]', e); if (!cancelled) setRegistered(false) })
    return () => { cancelled = true }
  }, [host])
  return registered
}
