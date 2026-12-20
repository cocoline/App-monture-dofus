// Lecture des captures dans le navigateur (OCR Tesseract.js, sans connexion).
// Analyse des lignes lues et fusion des captures qui se chevauchent.
(function (racine) {
  "use strict";

  const Noms = racine.Noms || (typeof require !== "undefined" ? require("./noms.js") : null);

  // ---------------------------------------------------------------- analyse
  // Confusions frequentes de l'OCR dans un nom (qui ne contient que des lettres).
  const CHIFFRE_VERS_LETTRE = { 0: "O", 1: "I", 2: "Z", 4: "A", 5: "S", 6: "G", 8: "B" };
  const ELLIPSE = /(\u2026|\.{2,}|,{2,})$/;

  function pairesValides(lettres) {
    let n = 0;
    for (let i = 1; i + 1 < lettres.length && i < 9; i += 2) {
      const paire = lettres.slice(i, i + 2);
      if (paire in Noms.CODES_COULEUR) n++;
    }
    if (lettres.slice(5, 9) === "SAUV") n += 2;
    return n;
  }

  // Extrait le nom de monture d'une ligne lue par l'OCR.
  // Renvoie null si la ligne n'est pas une ligne de monture (titre, bouton, etc.),
  // sinon { nom, signature } : nom tel que lu ("…" ajoute si coupe), signature = nom + nombres
  // de la ligne (generation, niveau), pour reconnaitre une meme ligne sur deux captures.
  function analyserLigne(texte) {
    const mots = String(texte).trim().split(/\s+/).filter(Boolean);
    let meilleur = null;
    for (const mot of mots) {
      const coupe = ELLIPSE.test(mot);
      const lettres = mot
        .replace(ELLIPSE, "")
        .replace(/[^A-Z0-9]/gi, "")
        .toUpperCase()
        .replace(/[0-9]/g, (c) => CHIFFRE_VERS_LETTRE[c] || c);
      if (lettres.length < 9 || !/^[A-Z]+$/.test(lettres)) continue;
      if (!meilleur || lettres.length > meilleur.lettres.length) meilleur = { lettres, coupe };
    }
    if (!meilleur) return null;

    const { lettres } = meilleur;
    // Une vraie ligne de monture : commence par M/F et ses codes couleur sont reconnus.
    if (!"MF".includes(lettres[0]) || pairesValides(lettres) < 3) return null;

    // Un nom fait toujours 13 lettres : plus court, c'est que le jeu l'a coupe.
    const coupe = meilleur.coupe || lettres.length < 13;
    const nom = coupe ? lettres + "\u2026" : lettres;
    const nombres = (String(texte).match(/\d+/g) || []).filter((n) => !lettres.includes(n));
    return { nom, signature: [lettres.slice(0, 13), ...nombres].join(" ") };
  }

  // Lignes d'une capture -> liste de { nom, signature } dans l'ordre.
  function analyserCapture(lignesTexte) {
    return lignesTexte.map(analyserLigne).filter(Boolean);
  }

  // Fusionne les captures : a la jonction, la plus longue suite de lignes identiques
  // (fin de la capture precedente = debut de la suivante) ne compte qu'une fois.
  function fusionner(captures) {
    const resultat = [];
    for (const capture of captures) {
      let chevauchement = 0;
      const max = Math.min(resultat.length, capture.length);
      for (let k = max; k > 0; k--) {
        let egal = true;
        for (let i = 0; i < k; i++) {
          if (resultat[resultat.length - k + i].signature !== capture[i].signature) {
            egal = false;
            break;
          }
        }
        if (egal) {
          chevauchement = k;
          break;
        }
      }
      resultat.push(...capture.slice(chevauchement));
    }
    return resultat;
  }

  // ---------------------------------------------------------------- OCR
  let moteur = null;

  function urlBlob(source) {
    return URL.createObjectURL(new Blob([source], { type: "application/javascript" }));
  }

  function base64VersOctets(b64) {
    const bin = atob(b64);
    const octets = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) octets[i] = bin.charCodeAt(i);
    return octets;
  }

  // Tout est charge depuis des fichiers locaux (vendor/), via des URL blob :
  // la page fonctionne meme ouverte directement depuis le disque (file://).
  async function demarrerMoteur(progression) {
    if (moteur) return moteur;
    const sources = racine.TESSERACT_SOURCES;
    moteur = racine.Tesseract.createWorker(
      [{ code: "eng", data: base64VersOctets(racine.TESSERACT_ENG_GZ_B64) }],
      racine.Tesseract.OEM.LSTM_ONLY,
      {
        // Moteur + worker dans un seul script : depuis file://, un worker ne peut pas
        // charger d'autre script, et tesseract.js n'en charge pas si le moteur est deja la.
        workerPath: urlBlob(sources.core + "\n;\n" + sources.worker),
        workerBlobURL: false,
        cacheMethod: "none",
        logger: (m) => progression && progression(m),
      }
    ).then(async (w) => {
      await w.setParameters({
        tessedit_pageseg_mode: racine.Tesseract.PSM.SPARSE_TEXT,
        tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.\u2026",
        preserve_interword_spaces: "1",
      });
      return w;
    });
    moteur.catch(() => (moteur = null));
    return moteur;
  }

  function chargerImage(fichier) {
    return new Promise((resoudre, rejeter) => {
      const img = new Image();
      img.onload = () => resoudre(img);
      img.onerror = () => rejeter(new Error(`Image illisible : ${fichier.name}`));
      img.src = URL.createObjectURL(fichier);
    });
  }

  // Recadre (zone en fractions 0..1), agrandit, passe en niveaux de gris et met
  // le texte en noir sur fond blanc : c'est ce que l'OCR lit le mieux.
  function preparer(img, zone) {
    const z = zone || { x: 0, y: 0, l: 1, h: 1 };
    const sx = Math.round(z.x * img.naturalWidth), sy = Math.round(z.y * img.naturalHeight);
    const sl = Math.max(1, Math.round(z.l * img.naturalWidth)), sh = Math.max(1, Math.round(z.h * img.naturalHeight));
    const echelle = Math.min(4, Math.max(1, 2400 / sl));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(sl * echelle);
    canvas.height = Math.round(sh * echelle);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, sl, sh, 0, 0, canvas.width, canvas.height);

    const donnees = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const p = donnees.data;
    const gris = new Uint8Array(p.length / 4);
    let somme = 0;
    for (let i = 0, j = 0; i < p.length; i += 4, j++) {
      // Le texte du jeu est clair : on garde la composante la plus lumineuse.
      gris[j] = Math.max(p[i], p[i + 1], p[i + 2]);
      somme += gris[j];
    }
    const fondSombre = somme / gris.length < 128;
    const seuil = otsu(gris);
    for (let i = 0, j = 0; i < p.length; i += 4, j++) {
      const texte = fondSombre ? gris[j] > seuil : gris[j] < seuil;
      const v = texte ? 0 : 255;
      p[i] = p[i + 1] = p[i + 2] = v;
      p[i + 3] = 255;
    }
    ctx.putImageData(donnees, 0, 0);
    return canvas;
  }

  function otsu(gris) {
    const hist = new Array(256).fill(0);
    for (const v of gris) hist[v]++;
    const total = gris.length;
    let sommeTotale = 0;
    for (let i = 0; i < 256; i++) sommeTotale += i * hist[i];
    let sommeB = 0, poidsB = 0, meilleur = 0, seuil = 127;
    for (let t = 0; t < 256; t++) {
      poidsB += hist[t];
      if (!poidsB) continue;
      const poidsF = total - poidsB;
      if (!poidsF) break;
      sommeB += t * hist[t];
      const mB = sommeB / poidsB, mF = (sommeTotale - sommeB) / poidsF;
      const variance = poidsB * poidsF * (mB - mF) * (mB - mF);
      if (variance > meilleur) {
        meilleur = variance;
        seuil = t;
      }
    }
    return seuil;
  }

  // Regroupe les mots lus en lignes d'apres leur position verticale.
  function lignesDepuisMots(mots) {
    const tries = mots
      .filter((m) => m.text && m.text.trim())
      .map((m) => ({ texte: m.text.trim(), x: m.bbox.x0, y: (m.bbox.y0 + m.bbox.y1) / 2, h: m.bbox.y1 - m.bbox.y0 }))
      .sort((a, b) => a.y - b.y);
    const lignes = [];
    for (const m of tries) {
      const derniere = lignes[lignes.length - 1];
      if (derniere && Math.abs(derniere.y - m.y) < Math.max(derniere.h, m.h) * 0.6) derniere.mots.push(m);
      else lignes.push({ y: m.y, h: m.h, mots: [m] });
    }
    return lignes.map((l) => l.mots.sort((a, b) => a.x - b.x).map((m) => m.texte).join(" "));
  }

  // fichiers : File[] dans l'ordre de defilement. Renvoie les lignes de monture fusionnees.
  async function lireCaptures(fichiers, zone, progression) {
    const w = await demarrerMoteur((m) => progression && progression({ etape: "moteur", ...m }));
    const captures = [];
    for (const [i, f] of fichiers.entries()) {
      progression && progression({ etape: "capture", index: i, total: fichiers.length });
      const img = await chargerImage(f);
      const { data } = await w.recognize(preparer(img, zone), {}, { blocks: true });
      const mots = [];
      for (const bloc of data.blocks || [])
        for (const para of bloc.paragraphs || [])
          for (const ligne of para.lines || []) mots.push(...(ligne.words || []));
      captures.push(analyserCapture(lignesDepuisMots(mots)));
      URL.revokeObjectURL(img.src);
    }
    return fusionner(captures);
  }

  const api = { analyserLigne, analyserCapture, fusionner, lireCaptures };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else racine.Lecture = api;
})(this);
