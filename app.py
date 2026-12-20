"""Application web : formulaire d'envoi des captures + endpoint JSON."""

from __future__ import annotations

from pathlib import Path

import anthropic
from fastapi import FastAPI, File, UploadFile
from fastapi.responses import FileResponse, JSONResponse

from montures.extraction import ErreurExtraction, extraire

app = FastAPI(title="Extracteur de montures Dofus")

INDEX = Path(__file__).parent / "static" / "index.html"
TAILLE_MAX = 5 * 1024 * 1024  # 5 Mo par image (limite de l'API)


@app.get("/")
def index() -> FileResponse:
    return FileResponse(INDEX)


@app.post("/extract")
async def extract(captures: list[UploadFile] = File(...)) -> JSONResponse:
    images: list[tuple[bytes, str]] = []
    for fichier in captures:
        donnees = await fichier.read()
        if len(donnees) > TAILLE_MAX:
            return JSONResponse({"erreur": f"{fichier.filename} depasse 5 Mo."}, status_code=413)
        images.append((donnees, fichier.content_type or ""))

    try:
        resultat = extraire(images)
    except ErreurExtraction as e:
        return JSONResponse({"erreur": str(e)}, status_code=422)
    except anthropic.AuthenticationError:
        return JSONResponse({"erreur": "Cle API Anthropic invalide ou absente."}, status_code=500)
    except anthropic.RateLimitError:
        return JSONResponse({"erreur": "Limite de requetes atteinte, reessayez."}, status_code=429)
    except anthropic.APIStatusError as e:
        return JSONResponse({"erreur": f"Erreur de l'API ({e.status_code})."}, status_code=502)
    except anthropic.APIConnectionError:
        return JSONResponse({"erreur": "Impossible de joindre l'API Anthropic."}, status_code=502)

    return JSONResponse(resultat)
