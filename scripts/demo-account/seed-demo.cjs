// Compte de démonstration ORYALIS : efface puis recrée un jeu de données fictif cohérent.
// Ne touche QUE le compte DEMO_EMAIL. Dates calculées par rapport au jour d'exécution.
//
//   node scripts/demo-account/seed-demo.cjs           → test à blanc (tout est annulé à la fin)
//   node scripts/demo-account/seed-demo.cjs --apply   → écrit réellement en production
//
// Lit SUPABASE_DB_PASSWORD dans .env.local. Ne jamais l'exécuter sur un autre compte.

const fs = require('fs')
const path = require('path')
const root = path.resolve(__dirname, '../..')
const pg = require(path.join(root, 'node_modules/pg'))

const DEMO_EMAIL = 'timjp09@gmail.com'
const APPLY = process.argv.includes('--apply')

const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)
  .filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]))

// ── Dates (Europe/Paris) ──────────────────────────────────────────────────────
function parisToday() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  return new Date(p + 'T12:00:00Z')
}
const TODAY = parisToday()
function day(n) { const d = new Date(TODAY); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
function at(n, hm) {
  const date = day(n)
  const guess = new Date(`${date}T${hm}:00Z`)
  const local = new Date(guess.toLocaleString('en-US', { timeZone: 'Europe/Paris' }))
  const utc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }))
  return new Date(guess.getTime() - (local - utc)).toISOString()
}
const MONTH = day(0).slice(0, 7)

// ── Catalogues officiels (ids réels) ─────────────────────────────────────────
const DT = {
  lavande: ['845863a4-a840-4e6a-934c-7362e07ae138', 'Lavande', 49.74],
  citron: ['7f8585d9-5053-4933-a18a-60e1c7f36c2e', 'Citron', 24.20],
  menthe: ['2929b6f4-f2f9-4b79-bf39-549d6819c02c', 'Menthe poivrée', 41.34],
  onguard: ['247a0854-8b55-4023-af73-065baed8fc75', 'On Guard', 60.85],
  serenity: ['3d0a5435-204c-400e-8c30-0d09e44fd84e', 'Serenity', 65.56],
  deepblue: ['e3ea0fb6-e391-4ff5-8159-6b9ee006f6dd', 'Deep Blue', 59.15],
  llv: ['06556908-c4a7-4632-ad6b-b0b5d279ed5c', 'LifeLong Vitality Pack', 142.97],
  encens: ['b1cb1856-d5ed-43fa-a56a-e0cd4803772d', 'Encens (Frankincense)', 128.40],
  teatree: ['3cccce66-0428-42d0-a452-f8f5364adab1', 'Tea Tree (Melaleuca)', 39.32],
}
const ZZ = {
  kitTest: ['5f04c81d-cb80-467e-86d2-2bb3d7ee1f0e', 'BalanceOil+ Kit with Test', 139],
  test: ['b3ae36ae-2bf8-4154-b768-742420373bcf', 'BalanceTest', 69],
  oil300: ['b39a1555-76a5-4207-bbea-69ef761747e9', 'BalanceOil+ 300 ml', 59],
  xtend: ['25aa9a7c-0a8a-413d-b439-12a763eb6f9a', 'Xtend+ 60 gélules', 42],
  protect: ['873a1eba-1e62-41df-b74c-212687f0b651', 'Protect+ 60 gélules', 53],
  biotic: ['9e1ce383-501f-42b2-9b01-15b6e8e8aa6e', 'ZinoBiotic+ 180 g', 39],
  collagen: ['a2c7ef65-b55a-4bd0-9ebd-7cb4ef67ae10', 'Collagen Boozt 10x46ml', 49],
}
const line = ([product_id, name, price], qty = 1) => ({ id: cryptoId(), product_id, name, qty, price })
const total = lines => Math.round(lines.reduce((s, l) => s + l.price * l.qty, 0) * 100) / 100
function cryptoId() { return require('crypto').randomUUID() }

// ── Contacts fictifs (téléphones dans la plage fictive 06 39 98 xx xx) ───────
const CONTACTS = [
  { k: 'claire', name: 'Claire Martin', city: 'Lyon', job: 'Infirmière', vip: true, since: -420, brands: [['dt', 'leader', null, 'DT-48213']] },
  { k: 'nicolas', name: 'Nicolas Roux', city: 'Bordeaux', job: 'Coach sportif', since: -300, brands: [['zz', 'partner', null, 'ZZ-77120']] },
  { k: 'lea', name: 'Léa Garnier', city: 'Grenoble', job: 'Professeure de yoga', since: -160, brands: [['dt', 'partner', 'claire', 'DT-51877']] },
  { k: 'hugo', name: 'Hugo Lambert', city: 'Nantes', job: 'Kinésithérapeute', since: -120, brands: [['zz', 'partner', 'nicolas', 'ZZ-80344']] },
  { k: 'sophie', name: 'Sophie Bernard', city: 'Annecy', job: 'Naturopathe', vip: true, since: -200, brands: [['dt', 'customer', null, 'DT-60412']] },
  { k: 'camille', name: 'Camille Dubois', city: 'Paris', job: 'Graphiste', since: -45, brands: [['zz', 'customer', null, null], ['dt', 'customer', null, null]] },
  { k: 'julien', name: 'Julien Fabre', city: 'Toulouse', job: 'Développeur', since: -75, brands: [['zz', 'customer', null, null]] },
  { k: 'manon', name: 'Manon Lefèvre', city: 'Chambéry', job: 'Sage-femme', since: -14, brands: [['dt', 'customer', 'lea', null]] },
  { k: 'antoine', name: 'Antoine Girard', city: 'Bordeaux', job: 'Cycliste amateur', since: -25, brands: [['zz', 'customer', 'nicolas', null]] },
  { k: 'chloe', name: 'Chloé Bonnet', city: 'Lyon', job: 'Esthéticienne', since: -60, brands: [['dt', 'customer', null, null]] },
  { k: 'elodie', name: 'Élodie Robin', city: 'Rennes', job: 'Comptable', since: -45, brands: [['zz', 'customer', 'hugo', null]] },
  { k: 'vincent', name: 'Vincent Morel', city: 'Marseille', job: 'Artisan', since: -150, brands: [['dt', 'customer', null, null]] },
  { k: 'mathieu', name: 'Mathieu Perrin', city: 'Lille', job: 'Commercial', since: -9, brands: [['zz', 'prospect', null, null]], stage: 'presentation_scheduled' },
  { k: 'ines', name: 'Inès Chevalier', city: 'Montpellier', job: 'Étudiante', since: -6, brands: [['dt', 'prospect', null, null]], stage: 'presentation_scheduled' },
  { k: 'pauline', name: 'Pauline Masson', city: 'Dijon', job: 'Assistante maternelle', since: -18, brands: [], stage: 'contacted' },
  { k: 'karim', name: 'Karim Benali', city: 'Strasbourg', job: 'Chef de projet', since: -21, brands: [], stage: 'presentation_completed' },
  { k: 'laura', name: 'Laura Faure', city: 'Nice', job: 'Fleuriste', since: -1, brands: [['zz', 'prospect', null, null, 'lead_page']], stage: 'new_lead' },
  { k: 'thomas', name: 'Thomas Blanc', city: 'Tours', job: 'Enseignant', since: -90, brands: [], stage: 'lost' },
]

async function main() {
  const c = new pg.Client({ connectionString: `postgresql://postgres.nhpvjfyjyculnijipzoa:${encodeURIComponent(env.SUPABASE_DB_PASSWORD)}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres` })
  await c.connect()
  const users = (await c.query('select id from auth.users where email = $1', [DEMO_EMAIL])).rows
  if (users.length !== 1) throw new Error('Compte de démo introuvable')
  const U = users[0].id
  const roles = (await c.query('select count(*)::int n from user_roles where user_id = $1', [U])).rows[0].n
  if (roles > 0) throw new Error('Le compte de démo a un rôle (owner/support) : arrêt par sécurité')

  const ins = async (table, row) => {
    const keys = Object.keys(row)
    const vals = keys.map(k => (row[k] !== null && typeof row[k] === 'object' && !Array.isArray(row[k])) || (Array.isArray(row[k]) && row[k].length && typeof row[k][0] === 'object') ? JSON.stringify(row[k]) : row[k])
    const r = await c.query(`insert into ${table} (${keys.join(',')}) values (${keys.map((_, i) => '$' + (i + 1)).join(',')}) returning id`, vals)
    return r.rows[0]?.id
  }

  await c.query('begin')
  try {
    await c.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`, [JSON.stringify({ sub: U, role: 'authenticated' }), U])

    // ── 1. Plan Conseiller (avant tout : quotas et fonctions réservées) ──────
    await c.query(`delete from subscriptions where user_id = $1 and provider = 'manual'`, [U])
    await ins('subscriptions', { user_id: U, provider: 'manual', status: 'active', plan: 'advisor', metadata: { reason: 'Compte de démonstration', granted_by: 'administration' } })

    // ── 2. Effacement des données CRM du compte ──────────────────────────────
    const appts = `(select id from appointments where user_id = '${U}')`
    for (const sql of [
      `delete from appointment_business_context where appointment_id in ${appts}`,
      `delete from appointment_notes where appointment_id in ${appts}`,
      `delete from appointment_attendees where appointment_id in ${appts}`,
      `delete from appointment_tasks where user_id = $1`,
      `delete from appointment_recap_shares where user_id = $1`,
      `delete from followups where user_id = $1`,
      `delete from interactions where user_id = $1`,
      `delete from notes where user_id = $1`,
      `delete from recommendations where user_id = $1`,
      `delete from alerts where user_id = $1`,
      `delete from client_events where user_id = $1`,
      `delete from order_items where user_id = $1`,
      `delete from orders where user_id = $1`,
      `delete from recurring_program_occurrences where user_id = $1`,
      `delete from recurring_programs where user_id = $1`,
      `delete from care_journeys where user_id = $1`,
      `delete from appointments where user_id = $1`,
      `delete from lead_submissions where user_id = $1`,
      `delete from lead_forms where user_id = $1`,
      `update client_brands set sponsor_client_id = null where user_id = $1`,
      `delete from client_brands where user_id = $1`,
      `update clients set sponsor_id = null where user_id = $1`,
      `delete from clients where user_id = $1`,
      `delete from upline_nodes where user_id = $1`,
      `delete from brands where user_id = $1`,
      `delete from goals where user_id = $1`,
    ]) await c.query(sql, sql.includes('$1') ? [U] : [])

    // ── 3. Profil ────────────────────────────────────────────────────────────
    await c.query(`update profiles set full_name = 'JP', specialty = 'Conseiller bien-être', locale = 'fr', timezone = 'Europe/Paris',
      active_catalog_slugs = array['doterra','zinzino'], onboarding_completed = true, updated_at = now() where id = $1`, [U])
    await c.query(`insert into user_business_profiles (user_id, activity_type, active_modules)
      values ($1, 'multi', array['renewals_lrp','calendar_sync','products','downline','goals','auto_order','auto_appointment','auto_no_contact','auto_first_order','client_import'])
      on conflict (user_id) do update set activity_type = excluded.activity_type, active_modules = excluded.active_modules, updated_at = now()`, [U])

    // ── 4. Marques et lignée ascendante ──────────────────────────────────────
    const cat = Object.fromEntries((await c.query(`select slug, id from catalogs where type = 'official'`)).rows.map(r => [r.slug, r.id]))
    const B = {
      dt: await ins('brands', { user_id: U, name: 'doTERRA', color: 'green', catalog_id: cat.doterra, program_name: 'LRP', role_labels: { customer: 'Client', partner: 'Conseillère', leader: 'Conseillère Leader' } }),
      zz: await ins('brands', { user_id: U, name: 'Zinzino', color: 'violet', catalog_id: cat.zinzino, program_name: 'Abonnement', role_labels: { customer: 'Client', partner: 'Partenaire', leader: 'Partenaire Leader' }, first_month_products: [ZZ.kitTest[1], ZZ.test[1]] }),
    }
    await ins('upline_nodes', { user_id: U, name: 'Sandrine Morel', member_id: 'DT-30051', position: 0, brand_id: B.dt })
    await ins('upline_nodes', { user_id: U, name: 'Patrick Lemaire', member_id: 'ZZ-61002', position: 0, brand_id: B.zz })

    // ── 5. Contacts ──────────────────────────────────────────────────────────
    const C = {}
    let n = 10
    const topRole = p => { const r = p.brands.map(b => b[1]); return r.includes('leader') ? 'leader' : r.includes('partner') ? 'partner' : r.includes('customer') ? 'customer' : 'prospect' }
    for (const p of CONTACTS) {
      const role = topRole(p)
      const stage = p.stage ?? (role === 'leader' || role === 'partner' ? 'distributor' : role === 'customer' ? 'customer' : 'new_lead')
      const first = p.name.split(' ')[0]
      const slug = p.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, '.')
      C[p.k] = await ins('clients', {
        user_id: U, full_name: p.name, first_name: first, email: `${slug}@example.com`, phone: `06 39 98 ${String(n).padStart(2, '0')} ${String(n * 3 % 100).padStart(2, '0')}`,
        language: 'fr', country: 'France', address: p.city, profession: p.job, is_vip: !!p.vip,
        inscription_date: day(p.since), first_contact_date: day(p.since), created_at: at(p.since, '10:00'),
        pipeline_stage: stage, status: role === 'prospect' ? 'prospect' : 'active',
        contact_role: role === 'leader' ? ['distributor', 'leader'] : role === 'partner' ? ['distributor'] : role === 'customer' ? ['customer'] : ['prospect'],
        source: p.k === 'laura' ? 'lead_page' : p.k === 'mathieu' ? 'instagram' : 'recommandation',
        contact_preference: n % 2 ? 'whatsapp' : 'call',
      })
      n++
    }
    for (const p of CONTACTS) for (const [b, role, sponsor, member, source] of p.brands) {
      await ins('client_brands', { user_id: U, client_id: C[p.k], brand_id: B[b], network_role: role, member_number: member, sponsor_client_id: sponsor ? C[sponsor] : null, source: source ?? 'manual', source_at: at(p.since, '10:00') })
    }

    // ── 6. Rendez-vous ───────────────────────────────────────────────────────
    const appt = async (k, d, hm, minutes, type, mode, title, status, brand, ctx) => {
      const start = at(d, hm)
      const end = new Date(new Date(start).getTime() + minutes * 60000).toISOString()
      const id = await ins('appointments', { user_id: U, client_id: C[k], title, appointment_type: type, status, start_at: start, end_at: end, meeting_mode: mode, brand_id: brand ? B[brand] : null, created_at: at(Math.min(d, 0) - 3, '09:00') })
      if (ctx) { const catId = brand ? cat[brand === 'dt' ? 'doterra' : 'zinzino'] : null; await ins('appointment_business_context', { appointment_id: id, brand_id: catId, catalog_id: catId, ...ctx }) }
      return id
    }
    const A = {}
    A.ines = await appt('ines', 0, '14:00', 45, 'discovery_call', 'video', 'Découverte des huiles essentielles', 'scheduled', 'dt', { pipeline_stage: 'presentation_scheduled', prospect_temperature: 'warm', commercial_intent: '{buy_product}' })
    A.laura = await appt('laura', 0, '17:30', 30, 'discovery_call', 'phone', 'Premier échange (page prospect)', 'scheduled', 'zz', { pipeline_stage: 'new_lead', prospect_temperature: 'warm', commercial_intent: '{buy_product}' })
    A.mathieu = await appt('mathieu', 1, '10:30', 60, 'product_presentation', 'in_person', 'Présentation BalanceOil + test', 'scheduled', 'zz', { pipeline_stage: 'presentation_scheduled', prospect_temperature: 'hot', commercial_intent: '{buy_product,become_customer}' })
    A.claire = await appt('claire', 2, '18:00', 60, 'team_meeting', 'video', 'Point d’équipe mensuel', 'scheduled', 'dt', null)
    A.sophie = await appt('sophie', 3, '11:00', 30, 'follow_up', 'phone', 'Point LRP du mois', 'scheduled', 'dt', null)
    A.hugo = await appt('hugo', 4, '19:00', 60, 'team_training', 'video', 'Formation : bien démarrer', 'scheduled', 'zz', null)
    A.pauline = await appt('pauline', 6, '09:30', 45, 'product_presentation', 'in_person', 'Atelier découverte', 'scheduled', null, null)
    A.karim = await appt('karim', -3, '15:00', 60, 'product_presentation', 'video', 'Présentation produits et opportunité', 'completed', 'zz', {
      pipeline_stage: 'presentation_completed', prospect_temperature: 'hot', commercial_intent: '{buy_product,become_distributor}', outcome: 'interested', other_outcomes: ['partner_potential'],
      product_interests: ['subscription'], partner_interests: ['extra_income'],
      discussed_products: [{ label: ZZ.kitTest[1], quantity: 1, productId: ZZ.kitTest[0], catalogId: cat.zinzino, considered: true, unitPriceEur: ZZ.kitTest[2] }] })
    A.manon = await appt('manon', -10, '18:30', 60, 'product_presentation', 'in_person', 'Atelier huiles essentielles', 'completed', 'dt', {
      pipeline_stage: 'customer', prospect_temperature: 'very_hot', commercial_intent: '{buy_product}', outcome: 'sale_completed', product_purchase_type: 'member',
      discussed_products: [DT.lavande, DT.menthe, DT.citron, DT.onguard].map(p => ({ label: p[1], quantity: 1, productId: p[0], catalogId: cat.doterra, considered: true, unitPriceEur: p[2] })) })
    A.camille = await appt('camille', -12, '12:30', 45, 'product_presentation', 'video', 'Présentation BalanceOil', 'completed', 'zz', {
      pipeline_stage: 'customer', prospect_temperature: 'hot', commercial_intent: '{buy_product,become_customer}', outcome: 'sale_completed', product_purchase_type: 'subscription' })
    A.antoine = await appt('antoine', -25, '19:00', 45, 'discovery_call', 'phone', 'Découverte nutrition sportive', 'completed', 'zz', {
      pipeline_stage: 'customer', prospect_temperature: 'warm', commercial_intent: '{buy_product}', outcome: 'sale_completed', product_purchase_type: 'simple' })

    // ── 7. Commandes et abonnements ──────────────────────────────────────────
    const order = async (k, d, lines, brandCat, extra = {}) => ins('orders', {
      user_id: U, client_id: C[k], product_name: lines.map(l => l.name).join(', '), products: lines, amount: total(lines), quantity: lines.reduce((s, l) => s + l.qty, 0),
      order_date: at(d, '11:00'), created_at: at(d, '11:00'), status: d < -5 ? 'delivered' : 'confirmed', order_type: 'customer', catalog_id: cat[brandCat], ...extra })
    const program = async (k, brand, label, start, months, firstLines, nextLines, opts = {}) => {
      const pid = await ins('recurring_programs', {
        user_id: U, client_id: C[k], brand_id: B[brand], label, status: 'active', start_date: day(start), frequency_value: 1, frequency_unit: 'month', end_mode: 'open_ended',
        renewal_mode: 'company_auto', loyalty_percent: opts.loyalty ?? null, renewal_products: nextLines, checkin_before_renewal: !!opts.checkin,
        next_occurrence_date: day(start + months * 30), created_at: at(start, '10:00') })
      for (let i = 0; i < months; i++) {
        const d = start + i * 30
        const lines = i === 0 ? firstLines : (opts.special && opts.special[i]) || nextLines
        const occ = await ins('recurring_program_occurrences', { user_id: U, client_id: C[k], recurring_program_id: pid, scheduled_date: day(d), status: 'confirmed', confirmed_at: at(d, '09:00'), auto_confirmed: i > 0, products: opts.special && opts.special[i] ? opts.special[i] : null })
        await order(k, d, lines, brand === 'dt' ? 'doterra' : 'zinzino', { recurring_program_id: pid, recurring_occurrence_id: occ, recurring_occurrence_date: day(d), is_first_order: i === 0, is_lrp: true, auto_renewal: i > 0 })
      }
      return pid
    }
    await program('sophie', 'dt', 'LRP mensuel', -95, 4, [line(DT.llv), line(DT.onguard), line(DT.lavande)], [line(DT.llv), line(DT.onguard)], { loyalty: 25, checkin: true, special: { 2: [line(DT.llv), line(DT.onguard), line(DT.encens)] } })
    await program('camille', 'zz', 'Abonnement BalanceOil', -12, 1, [line(ZZ.kitTest)], [line(ZZ.oil300)], { checkin: true })
    await program('julien', 'zz', 'Abonnement BalanceOil + Xtend', -70, 3, [line(ZZ.kitTest), line(ZZ.xtend)], [line(ZZ.oil300), line(ZZ.xtend)])
    await program('elodie', 'zz', 'Abonnement Collagène', -40, 2, [line(ZZ.collagen), line(ZZ.test)], [line(ZZ.collagen)])
    await program('lea', 'dt', 'LRP mensuel', -150, 5, [line(DT.llv), line(DT.serenity)], [line(DT.llv)], { loyalty: 30 })
    const ordManon = await order('manon', -10, [line(DT.lavande), line(DT.menthe), line(DT.citron), line(DT.onguard)], 'doterra', { is_first_order: true, appointment_id: A.manon })
    await order('antoine', -25, [line(ZZ.protect), line(ZZ.biotic)], 'zinzino', { is_first_order: true, appointment_id: A.antoine })
    await order('chloe', -48, [line(DT.lavande), line(DT.citron), line(DT.teatree)], 'doterra', { is_first_order: true })
    await order('vincent', -110, [line(DT.deepblue)], 'doterra', { is_first_order: true })
    await order('camille', -30, [line(DT.serenity)], 'doterra', { is_first_order: true })

    // ── 8. Échanges (historique) ─────────────────────────────────────────────
    const ex = (k, d, hm, type, subject, result, summary) => ins('interactions', { user_id: U, client_id: C[k], interaction_type: type, subject, summary, completion_result: result, completed_at: at(d, hm), created_at: at(d, hm) })
    await ex('vincent', -70, '10:00', 'call', 'Point sur Deep Blue', 'replied', 'Content du produit, pas de besoin pour le moment.')
    await ex('chloe', -40, '14:00', 'whatsapp', 'Réception de la commande', 'replied', 'Adore la lavande, utilise le citron dans l’eau.')
    await ex('julien', -14, '18:00', 'whatsapp', 'Résultat du BalanceTest', 'replied', 'Ratio passé de 12:1 à 4:1, très motivé.')
    await ex('camille', -8, '09:30', 'email', 'Bienvenue dans votre abonnement', 'sent', null)
    await ex('nicolas', -6, '20:00', 'call', 'Point équipe Zinzino', 'replied', 'Hugo démarre bien, Antoine intéressé par l’activité.')
    await ex('sophie', -5, '11:00', 'whatsapp', 'Commande LRP du mois', 'replied', 'Ajoute l’encens ce mois-ci.')
    await ex('elodie', -9, '12:00', 'sms', 'Réception du collagène', 'replied', null)
    await ex('ines', -4, '19:00', 'whatsapp', 'Prise de rendez-vous', 'replied', 'Intéressée par les huiles pour le sommeil.')
    await ex('claire', -3, '18:30', 'call', 'Préparer le point d’équipe', 'replied', 'Léa a deux nouvelles clientes ce mois-ci.')
    await ex('hugo', -2, '21:00', 'whatsapp', 'Questions sur la formation', 'replied', null)
    await ex('mathieu', -2, '13:00', 'whatsapp', 'Confirmation du rendez-vous', 'replied', null)
    await ex('thomas', -60, '17:00', 'call', 'Relance après présentation', 'replied', 'Pas intéressé pour le moment.')
    await ex('lea', -12, '20:30', 'call', 'Point sur ses premières clientes', 'replied', 'Deux nouvelles clientes, veut organiser un atelier.')
    await ex('antoine', -18, '19:30', 'whatsapp', 'Premiers retours Protect+', 'replied', null)

    // ── 9. Relances ──────────────────────────────────────────────────────────
    const fu = (k, d, title, type, msg, extra = {}) => ins('followups', { user_id: U, client_id: C[k], title, due_date: day(d), done: false, action_type: type, message_body: msg, created_at: at(Math.min(d, 0) - 2, '09:00'), ...extra })
    await fu('pauline', -2, 'Relancer après l’envoi des échantillons', 'whatsapp', 'Bonjour Pauline, avez-vous pu tester les échantillons ? Je serais ravi d’avoir votre avis !')
    await fu('vincent', -1, 'Reprendre contact — sans nouvelles depuis 70 jours', 'call', null, { auto_generated: true, automation_rule_id: 'noc_30d' })
    await fu('karim', 0, 'Envoyer la présentation de l’activité', 'whatsapp', 'Bonjour Karim, comme promis voici la présentation de l’activité. On en parle quand vous voulez !', { appointment_id: A.karim })
    await fu('laura', 0, 'Premier contact après votre page prospect', 'whatsapp', 'Bonjour Laura, merci pour votre message ! Je vous appelle ce soir comme convenu.')
    await fu('chloe', 2, 'Proposer de recommander la lavande', 'sms', 'Bonjour Chloé, votre flacon de lavande doit arriver à sa fin : je vous en remets un de côté ?')
    await fu('antoine', 5, 'Comment se passe le premier mois ?', 'whatsapp', 'Bonjour Antoine, un mois déjà ! Comment vous sentez-vous avec Protect+ ?', { order_id: null })
    await fu('camille', 6, 'Point avant le 2e mois d’abonnement', 'call', null)
    await fu('julien', 9, 'Proposer le 2e BalanceTest', 'whatsapp', 'Bonjour Julien, c’est le bon moment pour refaire le test et voir vos progrès !')
    await fu('thomas', 30, 'Reprendre des nouvelles', 'email', null)
    await ins('followups', { user_id: U, client_id: C.mathieu, title: 'Confirmer le rendez-vous', due_date: day(-2), done: true, action_type: 'whatsapp', created_at: at(-4, '09:00') })

    // ── 10. Accompagnement (Démarrage 30 jours) ──────────────────────────────
    const journey = await ins('care_journeys', { user_id: U, client_id: C.manon, template_key: 'start_30', label: 'Démarrage 30 jours', start_date: day(-10), created_at: at(-10, '20:00') })
    const steps = [
      ['d7', -3, 'J+7 · Premiers jours', 'Bonjour Manon, une semaine déjà ! Comment se passent vos premiers jours ? N’hésitez pas si vous avez la moindre question.', true],
      ['d15', 5, 'J+15 · Prise de nouvelles', 'Bonjour Manon, comment ça se passe depuis deux semaines ? Avez-vous trouvé votre rythme ?', false],
      ['d30', 20, 'J+30 · Bilan du premier mois', 'Bonjour Manon, un mois que vous avez démarré ! Je vous propose un petit point pour voir ce qui vous convient le mieux.', false],
    ]
    for (const [key, d, title, msg, done] of steps) {
      const fid = await ins('followups', { user_id: U, client_id: C.manon, title, due_date: day(d), done, action_type: 'whatsapp', care_journey_id: journey, care_step_key: key, message_body: msg, order_id: ordManon, created_at: at(-10, '20:00') })
      if (done) await ins('interactions', { user_id: U, client_id: C.manon, interaction_type: 'whatsapp', subject: title, summary: 'Ravie, utilise la lavande tous les soirs.', completion_result: 'replied', source_followup_id: fid, completed_at: at(-3, '19:00'), created_at: at(-3, '19:00') })
    }

    // ── 11. Notes, page prospect, objectifs ──────────────────────────────────
    await ins('notes', { user_id: U, client_id: C.sophie, content: 'Préfère être contactée le matin. Sensible aux odeurs fortes.', created_at: at(-60, '10:00') })
    await ins('notes', { user_id: U, client_id: C.karim, content: 'Cherche un complément de revenu, disponible le soir. Très à l’aise à l’oral.', created_at: at(-3, '16:10') })
    await ins('notes', { user_id: U, client_id: C.julien, content: 'Sportif (semi-marathon en avril). Objectif : récupération.', created_at: at(-70, '12:00') })
    await ins('lead_forms', { user_id: U, slug: 'jp-demo-zinzino', title: 'Découvre Zinzino avec moi', intro: 'Laissez-moi vos coordonnées, je vous recontacte pour faire le point ensemble.', brand_id: B.zz })
    for (const [metric, target] of [['new_clients', 4], ['appointments', 10], ['new_distributors', 1], ['revenue', 1500]]) {
      await ins('goals', { user_id: U, period: MONTH, metric, target })
    }

    // ── Résumé ───────────────────────────────────────────────────────────────
    const count = async t => (await c.query(`select count(*)::int n from ${t} where user_id = $1`, [U])).rows[0].n
    const summary = {}
    for (const t of ['clients', 'client_brands', 'appointments', 'followups', 'interactions', 'orders', 'recurring_programs', 'recurring_program_occurrences', 'care_journeys', 'notes', 'brands', 'upline_nodes', 'lead_forms', 'goals']) summary[t] = await count(t)
    console.log(JSON.stringify(summary))
    const plan = (await c.query('select plan, full_name from profiles where id = $1', [U])).rows[0]
    console.log('profil', JSON.stringify(plan))
    const cl = await c.query(`select full_name, status, contact_role, pipeline_stage, next_action_date::text, (last_interaction_at at time zone 'Europe/Paris')::date::text li from clients where user_id = $1 order by full_name`, [U])
    for (const r of cl.rows) console.log(' ', r.full_name.padEnd(16), String(r.status).padEnd(9), JSON.stringify(r.contact_role).padEnd(16), String(r.pipeline_stage).padEnd(22), r.next_action_date ?? '-', r.li ?? '-')

    if (APPLY) { await c.query('commit'); console.log('✅ ÉCRIT EN PRODUCTION') }
    else { await c.query('rollback'); console.log('↩️  TEST À BLANC : tout a été annulé') }
  } catch (e) {
    await c.query('rollback')
    throw e
  } finally {
    await c.end()
  }
}

main().catch(e => { console.error('ERREUR', e.message, e.detail ?? '', e.where ?? ''); process.exit(1) })
