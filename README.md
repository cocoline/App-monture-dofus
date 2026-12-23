# Extracteur de montures Dofus

Page web qui lit les captures de l'étable et donne les noms des montures en JSON :

```json
{"mounts": ["FORPOORORPOPO", "MININSAUVSAUV"], "illisibles": []}
```

**Il suffit d'un navigateur.** Pas d'installation, pas de serveur, pas de connexion internet :
la lecture des captures (OCR) se fait dans la page, et les images ne sont envoyées nulle part.
La page ne communique avec aucun service (ni Claude, ni autre) : sa politique de sécurité
(`Content-Security-Policy`, `connect-src 'none'`) interdit au navigateur toute connexion réseau.

## Utilisation

1. Téléchargez le dossier (bouton « Code » → « Download ZIP » sur GitHub), décompressez-le.
2. Ouvrez `index.html` dans le navigateur (double-clic).
3. Choisissez la source :
   - **Des captures d'écran** : ajoutez-les **dans l'ordre de défilement** (elles sont triées
     par nom de fichier, réordonnables avec ↑ ↓) ;
   - **Une vidéo** (MP4, WebM) : filmez l'écran en faisant défiler la liste de haut en bas,
     à la molette. La page mesure le défilement entre les images, reconstitue la liste
     complète comme une longue capture, puis la lit : chaque ligne n'est lue qu'une fois.
     Compter environ 1 min 30 de lecture pour une vidéo de 2 min 30 (≈ 300 montures).
4. Conseillé : tracez à la souris un rectangle autour de la liste des noms sur l'aperçu
   (la même zone sert pour toutes les captures ou toute la vidéo).
5. « Lire », vérifiez/corrigez les lignes lues, puis copiez ou téléchargez le JSON.
6. Un nom illisible ou manquant ? « Télécharger le .zip » donne une archive avec la vidéo
   (ou les captures), `illisibles.txt` (chaque nom illisible avec son numéro de ligne,
   l'instant de la vidéo ou la capture, sa hauteur en pixels dans l'image et les lignes
   voisines), `lignes.txt` (toutes les lignes lues avec leur position, pour retrouver un nom
   manquant) et `diagnostic.json` (défilement mesuré). Rien n'est envoyé : vous choisissez à
   qui transmettre ce fichier.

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
- `js/lecture.js` : OCR, lecture des vidéos, repérage des lignes de monture, fusion des captures.
- `js/zip.js` : création du .zip dans la page (sans compression, sans bibliothèque).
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
