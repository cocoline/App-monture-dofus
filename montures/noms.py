"""Normalisation et validation des noms de montures (13 lettres).

Format : SEXE (M/F) + COULEUR (4) + 1er PARENT (4) + 2e PARENT (4).
Une monture capturee porte SAUVSAUV a la place des deux parents.
"""

from __future__ import annotations

import re
import unicodedata

CODES_COULEUR = {
    "EB": "Ebene",
    "IN": "Indigo",
    "OR": "Orchidee",
    "PO": "Pourpre",
    "AM": "Amande",
    "IV": "Ivoire",
    "RO": "Roux",
    "TU": "Turquoise",
    "EM": "Emeraude",
    "PR": "Prune",
    "DO": "Dore",
    "AT": "Amethyste",
    "JA": "Jade",
    "RU": "Rubis",
    "SA": "Saphir",
}

SAUVAGE = "SAUV"

# Marques de troncature que le jeu (ou la transcription) peut produire.
_TRONCATURE = re.compile(r"(\u2026|\.{2,})\s*$")


def couleur_valide(bloc: str) -> bool:
    """Un bloc de 4 lettres = deux codes de 2 lettres (unie : AMAM, bicolore : AMDO/DOAM)."""
    return len(bloc) == 4 and bloc[:2] in CODES_COULEUR and bloc[2:] in CODES_COULEUR


def nom_valide(nom: str) -> bool:
    if len(nom) != 13 or nom[0] not in "MF":
        return False
    couleur, p1, p2 = nom[1:5], nom[5:9], nom[9:13]
    if not couleur_valide(couleur):
        return False
    if p1 == SAUVAGE and p2 == SAUVAGE:
        return True
    return couleur_valide(p1) and couleur_valide(p2)


def _nettoyer(texte: str) -> tuple[str, bool]:
    """Majuscules, sans accent, sans espace ni tiret. Renvoie (texte, tronque)."""
    texte = texte.strip()
    tronque = bool(_TRONCATURE.search(texte))
    texte = _TRONCATURE.sub("", texte)
    texte = unicodedata.normalize("NFKD", texte)
    texte = "".join(c for c in texte if not unicodedata.combining(c))
    texte = re.sub(r"[\s\-_]", "", texte).upper()
    return texte, tronque


def normaliser(brut: str) -> str | None:
    """Renvoie le nom normalise a 13 lettres, ou None s'il est illisible / hors format."""
    texte, tronque = _nettoyer(brut)
    if not re.fullmatch(r"[A-Z]+", texte or "-"):
        return None

    if tronque:
        # Nom coupe : le 2e parent est illisible, on le remplace par la couleur
        # de la monture. Il faut au moins SEXE + COULEUR + 1er PARENT lisibles.
        if len(texte) < 9:
            return None
        sexe, couleur, p1 = texte[0], texte[1:5], texte[5:9]
        # Monture capturee coupee (ex. "MININSAUVS…") : les deux parents sont SAUV.
        p2 = SAUVAGE if p1 == SAUVAGE else couleur
        texte = sexe + couleur + p1 + p2

    return texte if nom_valide(texte) else None


def construire_resultat(lignes: list[str], illisibles_modele: list[str]) -> dict:
    """Applique les regles a la transcription et produit le JSON final."""
    mounts: list[str] = []
    illisibles: list[str] = []
    for brut in lignes:
        nom = normaliser(brut)
        if nom is None:
            illisibles.append(brut.strip())
        else:
            mounts.append(nom)
    illisibles.extend(s.strip() for s in illisibles_modele if s.strip())
    return {"mounts": mounts, "illisibles": illisibles}
