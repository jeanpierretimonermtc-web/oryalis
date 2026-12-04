# Brancher une landing sur Oryalis (schéma B)

La landing affiche son propre formulaire et transmet les coordonnées du visiteur à Oryalis, qui crée le
contact chez le bon conseiller. Le visiteur ne quitte pas la landing.

Deux modes :

| | **Landing connectée** (recommandé) | **Code de liaison** (secours) |
|---|---|---|
| Qui appelle Oryalis | le **serveur** de la landing (ex. fonction Cloudflare) | le navigateur du visiteur |
| Désigne le conseiller par | son `p` (ex. `jean-pierre-timoner`) | son code `ol_…` |
| Travail par conseiller | **aucun** | recopier un code par conseiller |
| Anti-usurpation | clé secrète de la landing + e-mail du conseiller vérifié | domaine d'origine |

---

## 1. Landing connectée (recommandé)

### Une seule fois, par le propriétaire d'Oryalis

Console owner → **Landings** → « Déclarer une landing » : domaine `omega3-faire-le-point.pages.dev`.
Oryalis affiche **une seule fois** la clé secrète de la landing (`olk_` + 64 caractères) : la coller dans
les réglages serveur de la landing (variable **Secret** Cloudflare `ORYALIS_LANDING_KEY`), jamais dans le
code de la page.

### Chaque conseiller, dans Oryalis

Paramètres → Trouver des clients → **Mes liens** → carte de la marque → **Ma landing page** :
1. coller son adresse personnelle, avec son identifiant : `https://omega3-faire-le-point.pages.dev/?p=jean-pierre-timoner#formules` ;
2. enregistrer, puis activer **Recevoir les prospects de cette landing**.

Oryalis affiche « Connexion automatique ». Un même `p` ne peut être pris que par un seul compte.

### Côté landing

La liste des conseillers (`p` → e-mail) reste **privée**, côté serveur (variable Secret ou stockage KV
Cloudflare). L'**e-mail de chaque conseiller doit être celui de son compte Oryalis** : sinon la demande est
gardée en attente jusqu'à validation par le propriétaire d'Oryalis (rien n'est perdu).

Le navigateur appelle la fonction serveur de la landing (même domaine), qui appelle Oryalis :

```
POST https://oryalis.vercel.app/api/landing-lead
Authorization: Bearer <ORYALIS_LANDING_KEY>
Content-Type: application/json
```

| Champ | Obligatoire | Règle |
|---|---|---|
| `p` | oui | identifiant du conseiller, tel que dans l'adresse (`?p=…`) |
| `advisor_email` | oui | e-mail du conseiller, lu dans la liste privée de la landing |
| `visitor_ip` | conseillé | IP du visiteur (Cloudflare : en-tête `CF-Connecting-IP`), pour la limite par visiteur ; jamais stockée en clair |
| `name` | oui | nom et prénom, 2 à 120 caractères |
| `email` | `email` ou `phone` | e-mail valide, 200 caractères max |
| `phone` | `email` ou `phone` | 40 caractères max |
| `message` | non | 2000 caractères max |
| `consent` | oui | `true` : case d'accord cochée par le visiteur |
| `provenance` | non | ex. `landing-omega3` — minuscules, chiffres, tirets, 40 max (sinon ignoré) |
| `intent` | non | `commande`, `rappel`, `whatsapp`… — mêmes règles |
| `website` | **toujours vide** | champ piège invisible pour les robots (voir plus bas) |

### Exemple : fonction Cloudflare Pages `functions/api/lead.js`

```js
// Variables Cloudflare (type Secret) :
//   ORYALIS_LANDING_KEY = clé de la landing (console owner Oryalis)
//   ADVISORS_JSON       = {"jean-pierre-timoner":"jp@exemple.fr", ...}  (liste privée p → e-mail)
const ORYALIS = 'https://oryalis.vercel.app/api/landing-lead'

export async function onRequestPost({ request, env }) {
  let body
  try { body = await request.json() } catch { return json({ ok: false, error: 'invalid' }, 400) }
  const advisors = JSON.parse(env.ADVISORS_JSON || '{}')
  const p = String(body.p || '').toLowerCase()
  if (!advisors[p]) return json({ ok: false, error: 'not_found' }, 404)

  try {
    const res = await fetch(ORYALIS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.ORYALIS_LANDING_KEY}` },
      body: JSON.stringify({
        p,
        advisor_email: advisors[p],
        visitor_ip: request.headers.get('CF-Connecting-IP') || '',
        name: body.name, email: body.email, phone: body.phone, message: body.message,
        consent: body.consent === true,
        provenance: 'landing-omega3',
        intent: body.intent,
        website: body.website,
      }),
      signal: AbortSignal.timeout(5000),
    })
    const data = await res.json().catch(() => ({}))
    return json(res.ok ? { ok: true } : { ok: false, error: data.error || 'unavailable' }, res.ok ? 200 : res.status)
  } catch {
    return json({ ok: false, error: 'unavailable' }, 502)
  }
}

const json = (data, status) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
```

Dans la page, le formulaire appelle `/api/lead` (même domaine) avec `p` (lu dans l'adresse), les champs
du visiteur, `intent` et `website`.

---

## 2. Code de liaison (secours)

Pour une landing non déclarée dans la console owner : chaque conseiller active la réception sous son lien
landing et transmet son **code de liaison** (`ol_…`). Le navigateur appelle directement :

```
POST https://oryalis.vercel.app/api/landing-lead
Content-Type: application/json
{ "code": "ol_…", "name": …, "email": …, "phone": …, "message": …, "consent": true,
  "provenance": "landing-omega3", "intent": "commande", "website": "" }
```

Le site d'origine du navigateur doit être exactement le domaine de l'adresse enregistrée par le conseiller.

---

## Réponses (les deux modes)

| Statut | Corps | Que faire |
|---|---|---|
| 200 | `{ "ok": true }` | « Merci » puis la suite (commande, confirmation, WhatsApp) |
| 200 | `{ "ok": true, "status": "pending" }` | idem pour le visiteur (demande gardée, en attente de validation côté Oryalis) |
| 400 | `invalid` · `invalid_email` · `consent_required` | message d'erreur adapté au visiteur |
| 401 | `site_unknown` | clé de landing absente, invalide ou landing désactivée |
| 403 | `origin_refused` | (code de liaison) page hors du domaine déclaré |
| 404 | `not_found` | conseiller inconnu, ou réception désactivée par le conseiller |
| 429 | `rate_limited` | trop d'envois (30/heure par conseiller, 5/heure par visiteur) |
| 5xx | `unavailable` · `disabled` · `server_not_configured` | Oryalis indisponible : **solution de repli** |

La réponse ne contient jamais de donnée personnelle. Un doublon (même e-mail ou téléphone pour le même
conseiller dans la journée) répond `ok` : la demande existante est mise à jour, sans second contact.

## Règle obligatoire : une panne d'Oryalis ne bloque jamais une vente

Attendre **5 secondes au maximum**. En cas d'erreur, de délai dépassé ou de réseau indisponible :

- **Commander en ligne** → afficher quand même « Continuer vers la commande » ;
- **Écrire sur WhatsApp** → ouvrir quand même WhatsApp ;
- **Être recontacté(e)** → message d'erreur clair et proposition WhatsApp.

## Champ piège

Ajouter au formulaire un champ `website` caché aux humains (hors écran, `tabindex="-1"`,
`autocomplete="off"`, `aria-hidden="true"`) et toujours le transmettre. Un robot le remplit : Oryalis
répond `ok` sans rien enregistrer.

## Texte d'accord conseillé

« J'accepte que mes coordonnées soient transmises à {conseiller} pour être recontacté(e). »
Mettre à jour la politique de confidentialité de la landing : les données sont transmises au conseiller
via son espace Oryalis, hébergé dans l'Union européenne.

## Tester

Depuis la landing en ligne : envoyer le formulaire pour un conseiller connecté, puis vérifier dans Oryalis
le nouveau contact (provenance et intention sur la fiche) et « Dernière demande reçue » sous son lien landing.
