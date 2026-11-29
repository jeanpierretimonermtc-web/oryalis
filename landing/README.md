# Landing ORYALIS

Page de présentation statique (HTML/CSS/JS, sans build) : `index.html`, `style.css`, `script.js`,
`mentions-legales.html`, `confidentialite.html`, images dans `assets/`.

## Aperçu

Copiée dans `dist/landing/` au build de l'application (voir `vercel.json`) :
consultable sur https://oryalis.vercel.app/landing/ (non indexée par les moteurs de recherche).
En local : ouvrir `landing/index.html` dans un navigateur.

## Publication future sur oryalis.app

Deuxième projet Vercel relié à ce même dépôt, « Root Directory » = `landing`, sans commande de build.
Puis faire pointer le domaine OVH vers Vercel. Retirer alors la balise et l'en-tête « noindex ».

## Avant publication

- Compléter les repères `[À COMPLÉTER]` des mentions légales et de la politique de confidentialité,
  puis les faire relire par un professionnel.
- Refaire les captures (`assets/*.jpg`, 1600 px de large, JPEG) avec un compte de démonstration
  aux données fictives. Aperçu de partage : `assets/og-image.jpg` (1200 × 630).
- Vérifier que l'adresse `contact@oryalis.app` existe.
