"""Lecture des captures de l'etable avec Claude (vision + sortie JSON structuree)."""

from __future__ import annotations

import base64
import json

import anthropic

from .noms import CODES_COULEUR, construire_resultat

MODELE = "claude-opus-5-5"

TYPES_IMAGE = {"image/png", "image/jpeg", "image/gif", "image/webp"}

_CODES = "\n".join(f"   * {code} = {nom}" for code, nom in CODES_COULEUR.items())

SYSTEM_PROMPT = f"""Tu lis des captures d'ecran de l'etable du jeu Dofus et tu recopies les noms des montures.

Chaque ligne de la liste est UNE monture. Son nom est code sur 13 lettres, sans espace :
SEXE (M ou F) + COULEUR de la monture (4 lettres) + 1er PARENT (4 lettres) + 2e PARENT (4 lettres).
Exemple : FORPOORORPOPO = F + ORPO + OROR + POPO.
Monture capturee : SAUVSAUV a la place des deux parents, ex. MININSAUVSAUV.

Codes couleur (2 lettres) :
{_CODES}
Couleur unie = son code double (ex. AMAM). Bicolore = ses deux codes, dans un ordre ou dans l'autre (AMDO ou DOAM).

Regles :
   * Les captures sont fournies dans l'ordre de defilement de la liste.
   * Recopie le nom de CHAQUE ligne de la liste, une entree par ligne, dans l'ordre.
   * Deux lignes au meme nom = deux montures differentes : garde les deux.
   * Les captures se chevauchent quand on fait defiler la liste. Une ligne deja vue a la jonction de deux
     captures (meme nom, meme generation, meme niveau, au meme endroit de la suite) ne compte qu'une fois.
   * Ne recopie QUE le nom : ignore la generation (GEN. 4), le niveau, les jauges et les icones.
   * NOM COUPE : quand le jeu coupe un nom trop long et affiche "…", recopie-le TEL QU'IL EST AFFICHE,
     en gardant le "…" a la fin (ex. "FORPOORORPO…"). Ne complete pas le nom toi-meme.
   * Recopie chaque nom TEL QU'IL EST ECRIT : ne remets pas les codes dans un autre ordre, ne corrige rien.
   * Un nom dont le debut est illisible, ou qui ne suit pas ce format : ne le devine pas, mets-le tel quel
     dans "illisibles" (et pas dans "lignes").

Reponds avec le JSON demande : "lignes" (les noms lisibles, dans l'ordre) et "illisibles"."""

SCHEMA = {
    "type": "object",
    "properties": {
        "lignes": {"type": "array", "items": {"type": "string"}},
        "illisibles": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["lignes", "illisibles"],
    "additionalProperties": False,
}


class ErreurExtraction(Exception):
    pass


def extraire(images: list[tuple[bytes, str]], client: anthropic.Anthropic | None = None) -> dict:
    """images : liste de (octets, type MIME) dans l'ordre de defilement.

    Renvoie {"mounts": [...], "illisibles": [...]}.
    """
    if not images:
        raise ErreurExtraction("Aucune capture fournie.")

    contenu: list[dict] = []
    for i, (donnees, media_type) in enumerate(images, start=1):
        if media_type not in TYPES_IMAGE:
            raise ErreurExtraction(f"Format d'image non pris en charge : {media_type}")
        contenu.append({"type": "text", "text": f"Capture {i} :"})
        contenu.append(
            {
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": media_type,
                    "data": base64.standard_b64encode(donnees).decode("ascii"),
                },
            }
        )
    contenu.append(
        {"type": "text", "text": "Recopie les noms des montures de ces captures, dans l'ordre."}
    )

    client = client or anthropic.Anthropic()
    reponse = client.beta.messages.create(
        model=MODELE,
        max_tokens=16000,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": contenu}],
        output_config={
            "effort": "high",
            "format": {"type": "json_schema", "schema": SCHEMA},
        },
        # Si le modele refuse la requete, l'API la rejoue sur le modele de repli recommande.
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
    )

    if reponse.stop_reason == "refusal":
        raise ErreurExtraction("La requete a ete refusee par le modele.")
    if reponse.stop_reason == "max_tokens":
        raise ErreurExtraction("Reponse tronquee : envoyez moins de captures a la fois.")

    texte = next((b.text for b in reponse.content if b.type == "text"), None)
    if texte is None:
        raise ErreurExtraction("Reponse vide du modele.")
    try:
        donnees = json.loads(texte)
    except json.JSONDecodeError as e:
        raise ErreurExtraction(f"JSON invalide renvoye par le modele : {e}") from e

    return construire_resultat(donnees.get("lignes", []), donnees.get("illisibles", []))
