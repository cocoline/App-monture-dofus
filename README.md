# Extracteur de montures Dofus

Application web : on envoie les captures de l'étable dans un formulaire, et elle renvoie
uniquement du JSON :

```json
{"mounts": ["FORPOORORPOPO", "MININSAUVSAUV"], "illisibles": []}
```

## Fonctionnement

1. **Lecture (Claude, vision)** : les captures sont envoyées à Claude dans l'ordre. Le modèle
   recopie chaque ligne telle qu'elle est affichée (en gardant le « … » des noms coupés) et
   dédoublonne les lignes répétées à la jonction de deux captures. La réponse est contrainte
   par un schéma JSON.
2. **Règles (code, `montures/noms.py`)** : majuscules, retrait des accents, espaces et tirets ;
   un nom coupé reçoit la couleur de la monture comme 2e parent (`FORPOORORPO…` → `FORPOORORORPO`) ;
   chaque nom est vérifié (sexe M/F, codes couleur connus, `SAUVSAUV` pour une capture).
   Tout nom hors format va dans `illisibles`.

## Lancer

```bash
pip install -r requirements.txt
```

```bash
export ANTHROPIC_API_KEY=...   # ou : ant auth login
```

```bash
uvicorn app:app --reload
```

Ouvrir http://localhost:8000, ajouter les captures (triées par nom de fichier, réordonnables),
puis « Extraire les noms ».

API directe :

```bash
curl -F captures=@capture1.png -F captures=@capture2.png http://localhost:8000/extract
```

## Tests

```bash
python -m pytest -q
```
