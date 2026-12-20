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
  // tolerance : pour la video, une ligne mal lue sur 4 dans un long chevauchement
  // n'empeche pas de le reconnaitre (les images d'une video se recouvrent beaucoup).
  function fusionner(captures, tolerance) {
    const resultat = [];
    for (const capture of captures) {
      let chevauchement = 0;
      const max = Math.min(resultat.length, capture.length);
      for (let k = max; k > 0; k--) {
        const permis = tolerance ? Math.floor((k - 1) / 3) : 0;
        let ecarts = 0;
        for (let i = 0; i < k && ecarts <= permis; i++) {
          if (resultat[resultat.length - k + i].signature !== capture[i].signature) ecarts++;
        }
        if (ecarts <= permis) {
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
  // Dimensions d'une image, d'une video ou d'un canvas.
  function dimensions(source) {
    return {
      l: source.naturalWidth || source.videoWidth || source.width,
      h: source.naturalHeight || source.videoHeight || source.height,
    };
  }

  // Rectangle source (en pixels) correspondant a la zone choisie.
  function rectangle(source, zone) {
    const z = zone || { x: 0, y: 0, l: 1, h: 1 };
    const d = dimensions(source);
    return {
      sx: Math.round(z.x * d.l),
      sy: Math.round(z.y * d.h),
      sl: Math.max(1, Math.round(z.l * d.l)),
      sh: Math.max(1, Math.round(z.h * d.h)),
    };
  }

  function preparer(img, zone) {
    const { sx, sy, sl, sh } = rectangle(img, zone);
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
  // Une ligne dont le texte touche le haut ou le bas de l'image est coupee : on l'ignore,
  // elle est entiere sur la capture voisine.
  function lignesDepuisMots(mots, hauteur) {
    const tries = mots
      .filter((m) => m.text && m.text.trim())
      .map((m) => ({ texte: m.text.trim(), x: m.bbox.x0, y0: m.bbox.y0, y1: m.bbox.y1, y: (m.bbox.y0 + m.bbox.y1) / 2, h: m.bbox.y1 - m.bbox.y0 }))
      .sort((a, b) => a.y - b.y);
    const lignes = [];
    for (const m of tries) {
      const derniere = lignes[lignes.length - 1];
      if (derniere && Math.abs(derniere.y - m.y) < Math.max(derniere.h, m.h) * 0.6) derniere.mots.push(m);
      else lignes.push({ y: m.y, h: m.h, mots: [m] });
    }
    const marge = 2;
    return lignes
      .filter((l) => !l.mots.some((m) => m.y0 <= marge || m.y1 >= hauteur - marge))
      .map((l) => l.mots.sort((a, b) => a.x - b.x).map((m) => m.texte).join(" "));
  }

  // OCR d'une image (ou d'une image de video) -> lignes de monture de cette image.
  async function lireSource(w, source, zone) {
    const canvas = preparer(source, zone);
    const { data } = await w.recognize(canvas, {}, { blocks: true });
    const mots = [];
    for (const bloc of data.blocks || [])
      for (const para of bloc.paragraphs || [])
        for (const ligne of para.lines || []) mots.push(...(ligne.words || []));
    return analyserCapture(lignesDepuisMots(mots, canvas.height));
  }

  // fichiers : File[] dans l'ordre de defilement. Renvoie les lignes de monture fusionnees.
  async function lireCaptures(fichiers, zone, progression) {
    const w = await demarrerMoteur((m) => progression && progression({ etape: "moteur", ...m }));
    const captures = [];
    for (const [i, f] of fichiers.entries()) {
      progression && progression({ etape: "capture", index: i, total: fichiers.length });
      const img = await chargerImage(f);
      captures.push(await lireSource(w, img, zone));
      URL.revokeObjectURL(img.src);
    }
    return fusionner(captures);
  }

  // ---------------------------------------------------------------- video
  function chargerVideo(fichier) {
    return new Promise((resoudre, rejeter) => {
      const video = document.createElement("video");
      video.muted = true;
      video.preload = "auto";
      video.playsInline = true;
      video.onloadeddata = () => resoudre(video);
      video.onerror = () => rejeter(new Error(`Video illisible par ce navigateur : ${fichier.name} (essayez MP4 ou WebM)`));
      video.src = URL.createObjectURL(fichier);
    });
  }

  function allerA(video, t) {
    return new Promise((resoudre) => {
      video.onseeked = () => resoudre();
      video.currentTime = t;
    });
  }

  // Miniature en niveaux de gris de la zone, pour mesurer le mouvement entre deux instants.
  function miniature(video, zone, ctx) {
    const { sx, sy, sl, sh } = rectangle(video, zone);
    ctx.drawImage(video, sx, sy, sl, sh, 0, 0, ctx.canvas.width, ctx.canvas.height);
    const p = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
    const g = new Uint8Array(p.length / 4);
    for (let i = 0, j = 0; i < p.length; i += 4, j++) g[j] = (p[i] + p[i + 1] + p[i + 2]) / 3;
    return g;
  }

  function ecart(a, b) {
    if (!a || !b) return Infinity;
    let s = 0;
    for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
    return s / a.length;
  }

  // Premiere image de la video, pour choisir la zone. Renvoie une URL d'image.
  async function apercuVideo(fichier) {
    const video = await chargerVideo(fichier);
    await allerA(video, Math.min(0.1, video.duration / 2 || 0));
    const d = dimensions(video);
    const c = document.createElement("canvas");
    c.width = d.l;
    c.height = d.h;
    c.getContext("2d").drawImage(video, 0, 0);
    URL.revokeObjectURL(video.src);
    return c.toDataURL("image/png");
  }

  // Video de la liste qu'on fait defiler. On regarde la video tous les `pas` secondes ;
  // on lit les instants ou la liste est immobile (image nette) et qui montrent du nouveau.
  async function lireVideo(fichier, zone, progression, pas = 0.25) {
    const w = await demarrerMoteur((m) => progression && progression({ etape: "moteur", ...m }));
    const video = await chargerVideo(fichier);
    const duree = video.duration;
    if (!isFinite(duree) || duree <= 0) throw new Error("Duree de la video inconnue.");

    const ctx = Object.assign(document.createElement("canvas"), { width: 64, height: 96 }).getContext("2d", { willReadFrequently: true });
    const IMMOBILE = 1.5, NOUVEAU = 1.0, ATTENTE_MAX = 1.0;
    const captures = [];
    let precedente = null, derniereLue = null, tDerniereLue = -Infinity, lues = 0;

    for (let t = 0; t <= duree + 1e-6; t += pas) {
      const instant = Math.min(t, Math.max(0, duree - 0.05));
      await allerA(video, instant);
      const mini = miniature(video, zone, ctx);
      const immobile = ecart(mini, precedente) < IMMOBILE;
      const nouveau = ecart(mini, derniereLue) > NOUVEAU;
      const fin = t + pas > duree;
      precedente = mini;
      progression && progression({ etape: "video", temps: instant, duree, lues });
      if (nouveau && (immobile || fin || instant - tDerniereLue >= ATTENTE_MAX)) {
        captures.push(await lireSource(w, video, zone));
        derniereLue = mini;
        tDerniereLue = instant;
        lues++;
      }
    }
    URL.revokeObjectURL(video.src);
    return fusionner(captures, true);
  }

  const api = { analyserLigne, analyserCapture, fusionner, lireCaptures, lireVideo, apercuVideo };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else racine.Lecture = api;
})(this);
