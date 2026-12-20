# Extracteur de montures Dofus

Page web qui lit les captures de l'étable et donne les noms des montures en JSON :

```json
{"mounts": ["FORPOORORPOPO", "MININSAUVSAUV"], "illisibles": []}
```

**Il suffit d'un navigateur.** Pas d'installation, pas de serveur, pas de connexion internet :
la lecture des captures (OCR) se fait dans la page, et les images ne sont envoyées nulle part.

## Utilisation

1. Téléchargez le dossier (bouton « Code » → « Download ZIP » sur GitHub), décompressez-le.
2. Ouvrez `index.html` dans le navigateur (double-clic).
3. Ajoutez les captures de l'étable **dans l'ordre de défilement**.
4. Conseillé : tracez à la souris un rectangle autour de la colonne des noms sur la première
   capture (la même zone sert pour toutes).
5. « Lire les captures », vérifiez/corrigez les lignes lues, puis copiez ou téléchargez le JSON.

## Règles appliquées

- Une ligne = une monture ; deux lignes au même nom sont gardées toutes les deux.
- À la jonction de deux captures, la suite de lignes identiques (même nom, même génération,
  même niveau) n'est comptée qu'une fois.
- Seul le nom est gardé (génération, niveau, jauges ignorés).
- Nom coupé (« … », ou moins de 13 lettres) : le 2e parent devient la couleur de la monture
  (`FORPOORORPO…` → `FORPOORORORPO`). Monture capturée coupée : `MININSAUVS…` → `MININSAUVSAUV`.
- Majuscules, sans accent, espace ni tiret ; chaque nom est vérifié (M/F, codes couleur,
  `SAUVSAUV`). Un nom hors format va dans `illisibles`.

## Contenu

- `index.html` : la page.
- `js/noms.js` : règles de format et de validation des noms.
- `js/lecture.js` : OCR, repérage des lignes de monture, fusion des captures.
- `vendor/` : [Tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 et son modèle anglais,
  intégrés pour fonctionner hors ligne (licence Apache-2.0).

## Développement (facultatif, nécessite Node)

```bash
node --test tests/*.test.js
```

Régénérer `vendor/` :

```bash
npm i --no-save tesseract.js@7.0.0 @tesseract.js-data/eng && node outils/construire-vendor.mjs
```
