// LANDING-LEADS-1/2 — Porte d'entrée publique du schéma B : une landing envoie les coordonnées d'un
// visiteur, Oryalis crée le contact chez le bon conseiller. Deux modes :
//   • Landing connectée (recommandé) : appel depuis le SERVEUR de la landing (ex. fonction Cloudflare),
//     en-tête « Authorization: Bearer olk_… » (clé de la landing, créée dans la console owner). Le
//     conseiller est désigné par son « p » ; l'e-mail transmis par la landing doit être celui de son compte.
//   • Code de liaison (secours) : appel depuis le navigateur avec le code « ol_… » du conseiller ; le site
//     d'origine doit être le domaine déclaré.
// Ne renvoie jamais de donnée personnelle. Les contrôles métier sont faits en base (fonctions réservées à
// service_role). Variables serveur : SUPABASE_SERVICE_ROLE_KEY, LEAD_IP_SALT ; LANDING_LEADS_ENABLED=off coupe tout.
import { createHash } from 'node:crypto'

const TAG = /^[a-z0-9-]{1,40}$/
const CODE = /^ol_[0-9a-f]{32}$/
const SITE_SECRET = /^olk_[0-9a-f]{64}$/
const TIMEOUT_MS = 8000
const DB_ERRORS = {
  LEAD_SITE_UNKNOWN: [401, 'site_unknown'],
  LEAD_NOT_FOUND: [404, 'not_found'],
  LEAD_ORIGIN_REFUSED: [403, 'origin_refused'],
  LEAD_INVALID_EMAIL: [400, 'invalid_email'],
  LEAD_CONSENT_REQUIRED: [400, 'consent_required'],
  LEAD_INVALID: [400, 'invalid'],
  LEAD_RATE_LIMIT: [429, 'rate_limited'],
}

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

function parseBody(body) {
  if (body && typeof body === 'object') return body
  if (typeof body === 'string') {
    try { return JSON.parse(body) } catch { return null }
  }
  return null
}

async function callRpc(supabaseUrl, serviceKey, fn, payload) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const headers = { apikey: serviceKey, 'Content-Type': 'application/json' }
    // Ancienne clé (JWT) : aussi en Authorization. Nouvelle clé sb_secret_ : l'en-tête apikey suffit.
    if (!serviceKey.startsWith('sb_')) headers.Authorization = `Bearer ${serviceKey}`
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${fn}`, { method: 'POST', headers, signal: controller.signal, body: JSON.stringify(payload) })
    const data = await response.json().catch(() => null)
    return { response, data }
  } finally {
    clearTimeout(timer)
  }
}

export default async function handler(req, res) {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : ''
  if (/^https:\/\/[^/\s]+$/i.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'content-type')
    res.setHeader('Access-Control-Max-Age', '86400')
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' })

  if ((process.env.LANDING_LEADS_ENABLED ?? '').toLowerCase() === 'off') return res.status(503).json({ error: 'disabled' })
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const salt = process.env.LEAD_IP_SALT
  if (!supabaseUrl || !serviceKey || !salt) return res.status(500).json({ error: 'server_not_configured' })

  const body = parseBody(req.body)
  if (!body) return res.status(400).json({ error: 'invalid' })

  // Champ piège invisible : un robot le remplit, un humain non. Réponse identique à un succès.
  if (text(body.website, 200)) return res.status(200).json({ ok: true })

  const authorization = String(req.headers.authorization ?? '')
  const siteSecret = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
  const serverMode = siteSecret !== ''
  if (serverMode && !SITE_SECRET.test(siteSecret)) return res.status(401).json({ error: 'site_unknown' })

  // Empreinte du visiteur : en mode serveur, son IP est transmise par la landing ; sinon celle de l'appel.
  const ip = serverMode
    ? text(body.visitor_ip, 64)
    : String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket?.remoteAddress || ''
  const visitorHash = ip ? createHash('sha256').update(`${salt}:${ip}`).digest('hex') : null

  const provenance = text(body.provenance, 40)
  const intent = text(body.intent, 40)
  const contact = {
    p_visitor_hash: visitorHash,
    p_full_name: text(body.name, 120),
    p_email: text(body.email, 200) || null,
    p_phone: text(body.phone, 40) || null,
    p_message: text(body.message, 2000) || null,
    p_consent: body.consent === true,
    p_provenance: TAG.test(provenance) ? provenance : null,
    p_intent: TAG.test(intent) ? intent : null,
  }

  let fn
  let payload
  if (serverMode) {
    const p = text(body.p, 80)
    if (!p) return res.status(404).json({ error: 'not_found' })
    fn = 'submit_site_lead'
    payload = { p_site_secret: siteSecret, p_p: p, p_advisor_email: text(body.advisor_email, 200) || null, ...contact }
  } else {
    const code = text(body.code, 64)
    if (!CODE.test(code)) return res.status(404).json({ error: 'not_found' })
    fn = 'submit_landing_lead'
    payload = { p_code: code, p_origin: origin, ...contact }
  }

  try {
    const { response, data } = await callRpc(supabaseUrl, serviceKey, fn, payload)
    if (response.ok) return res.status(200).json(data === 'pending' ? { ok: true, status: 'pending' } : { ok: true })
    const message = typeof data?.message === 'string' ? data.message : ''
    const known = Object.keys(DB_ERRORS).find(key => message.includes(key))
    if (known) {
      const [status, error] = DB_ERRORS[known]
      return res.status(status).json({ error })
    }
    console.error('[landing-lead]', fn, response.status, data?.code ?? 'unknown')
    return res.status(502).json({ error: 'unavailable' })
  } catch (e) {
    console.error('[landing-lead]', fn, e?.name === 'AbortError' ? 'timeout' : 'request_failed')
    return res.status(502).json({ error: 'unavailable' })
  }
}
