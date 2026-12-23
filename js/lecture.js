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
        // Un nom commence par M ou F : ce qui precede la premiere lettre est parasite.
        .replace(/^[^A-Z]+/, "")
        .replace(/[0-9]/g, (c) => CHIFFRE_VERS_LETTRE[c] || c)
        // Le nom s'arrete au premier signe qui n'est pas une lettre (ex. "GEN.3" colle).
        .match(/^[A-Z]*/)[0];
      if (lettres.length < 9) continue;
      if (!meilleur || lettres.length > meilleur.lettres.length) meilleur = { lettres, coupe };
    }
    if (!meilleur) return null;

    let { lettres } = meilleur;
    // L'icone de la monture, juste avant le nom, est parfois lue comme 1 ou 2 lettres
    // collees au nom ("XMAMAMINEBPOEB") ; des signes peuvent aussi suivre le nom.
    // On garde le premier nom de 13 lettres valide trouve dans le mot.
    if (!Noms.nomValide(lettres)) {
      for (let k = 0; k <= Math.min(4, lettres.length - 13); k++) {
        if (Noms.nomValide(lettres.slice(k, k + 13))) {
          lettres = lettres.slice(k, k + 13);
          break;
        }
      }
    }
    if (!Noms.nomValide(lettres) && !"MF".includes(lettres[0])) {
      // Nom coupe ou mal lu precede de lettres parasites : on saute jusqu'au M/F
      // qui donne les codes couleur les plus credibles.
      let mieux = null;
      for (let k = 1; k <= Math.min(4, lettres.length - 9); k++) {
        const c = lettres.slice(k);
        if ("MF".includes(c[0]) && pairesValides(c) >= 3 && (!mieux || pairesValides(c) > pairesValides(mieux))) mieux = c;
      }
      if (mieux) lettres = mieux;
    }
    // Monture capturee : "SAUVSAUV" est parfois lu "SAUVSAUYV" ou "SAUVSAULV..." ; les
    // deux parents d'une monture capturee sont toujours SAUV, on retablit donc le nom.
    if (lettres.length > 13 && lettres.slice(5, 12) === "SAUVSAU") lettres = lettres.slice(0, 5) + "SAUVSAUV";
    // Une vraie ligne de monture : commence par M/F et ses codes couleur sont reconnus.
    if (!"MF".includes(lettres[0]) || pairesValides(lettres) < 3) return null;

    // Un nom fait toujours 13 lettres : plus court, c'est que le jeu l'a coupe.
    const coupe = meilleur.coupe || lettres.length < 13;
    const nom = coupe ? lettres + "\u2026" : lettres;
    const nombres = (String(texte).match(/\d+/g) || []).filter((n) => !lettres.includes(n));
    return { nom, signature: [lettres.slice(0, 13), ...nombres].join(" ") };
  }

  // Lignes d'une capture -> liste de { nom, signature } dans l'ordre.
  // Accepte des textes, ou des objets { texte, y } (y = position verticale dans l'image).
  function analyserCapture(lignesTexte) {
    const res = [];
    for (const l of lignesTexte) {
      const r = analyserLigne(typeof l === "string" ? l : l.texte);
      if (!r) continue;
      if (typeof l !== "string") r.y = l.y;
      res.push(r);
    }
    return res;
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
        for (let i = 0; i < k && egal; i++) {
          egal = resultat[resultat.length - k + i].signature === capture[i].signature;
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

  function preparer(img, zone, echelleImposee) {
    const { sx, sy, sl, sh } = rectangle(img, zone);
    const echelle = echelleImposee || Math.min(4, Math.max(1, 2400 / sl));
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
    const L = canvas.width, Hc = canvas.height;
    const noir = new Uint8Array(L * Hc);
    for (let j = 0; j < noir.length; j++) noir[j] = (fondSombre ? gris[j] > seuil : gris[j] < seuil) ? 1 : 0;
    effacerTraits(noir, L, Hc, echelle);
    for (let i = 0, j = 0; i < p.length; i += 4, j++) {
      const v = noir[j] ? 0 : 255;
      p[i] = p[i + 1] = p[i + 2] = v;
      p[i + 3] = 255;
    }
    ctx.putImageData(donnees, 0, 0);
    canvas.echelle = echelle;
    return canvas;
  }

  // Efface les longs traits droits (cadre jaune d'une ligne survolee, barre de defilement) :
  // l'OCR prend sinon le contenu d'un cadre pour une figure et ne le lit pas. Aucune lettre
  // n'a de trait aussi long (une lettre fait ~15 px de haut dans le jeu).
  function effacerTraits(noir, L, H, echelle) {
    const maxH = Math.max(40, L * 0.25), maxV = 30 * echelle;
    const aEffacer = [];
    for (let y = 0; y < H; y++) {
      let debut = -1;
      for (let x = 0; x <= L; x++) {
        const v = x < L && noir[y * L + x];
        if (v && debut < 0) debut = x;
        if (!v && debut >= 0) {
          if (x - debut > maxH) aEffacer.push([y * L + debut, y * L + x, 1]);
          debut = -1;
        }
      }
    }
    for (let x = 0; x < L; x++) {
      let debut = -1;
      for (let y = 0; y <= H; y++) {
        const v = y < H && noir[y * L + x];
        if (v && debut < 0) debut = y;
        if (!v && debut >= 0) {
          if (y - debut > maxV) aEffacer.push([debut * L + x, y * L + x, L]);
          debut = -1;
        }
      }
    }
    for (const [a, b, pas] of aEffacer) for (let k = a; k < b; k += pas) noir[k] = 0;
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
      .map((l) => ({ y: l.y, texte: l.mots.sort((a, b) => a.x - b.x).map((m) => m.texte).join(" ") }));
  }

  async function ocr(w, source, zone, echelle) {
    const canvas = preparer(source, zone, echelle);
    const { data } = await w.recognize(canvas, {}, { blocks: true });
    const mots = [];
    for (const bloc of data.blocks || [])
      for (const para of bloc.paragraphs || [])
        for (const ligne of para.lines || []) mots.push(...(ligne.words || []));
    const lignes = analyserCapture(lignesDepuisMots(mots, canvas.height));
    for (const l of lignes) l.y /= canvas.echelle;
    return lignes;
  }

  const valide = (nom) => Noms.normaliser(nom) !== null;

  function mediane(v) {
    if (!v.length) return 0;
    const t = [...v].sort((a, b) => a - b);
    return t[Math.floor(t.length / 2)];
  }

  // OCR d'une image (ou d'un canvas) -> lignes de monture, y en pixels de la zone lue.
  // Une ligne dont le nom lu ne respecte pas le format (une lettre mal lue, ex. T lu I) est
  // relue seule, a plusieurs agrandissements : on garde la premiere relecture au bon format.
  // Rien n'est devine : si aucune relecture n'est valide, la lecture d'origine est gardee
  // (elle ira dans "illisibles").
  async function lireSource(w, source, zone) {
    const lignes = await ocr(w, source, zone);
    const { sx, sy, sl, sh } = rectangle(source, zone);
    const ecarts = [];
    for (let i = 1; i < lignes.length; i++) ecarts.push(lignes[i].y - lignes[i - 1].y);
    const pasLigne = mediane(ecarts.filter((e) => e > 10)) || 50;
    const m = Math.round(pasLigne * 0.6);

    const decouper = (haut, bas) => {
      haut = Math.max(0, Math.round(haut));
      bas = Math.min(sh, Math.round(bas));
      const c = document.createElement("canvas");
      c.width = sl;
      c.height = Math.max(1, bas - haut);
      c.getContext("2d").drawImage(source, sx, sy + haut, sl, c.height, 0, 0, sl, c.height);
      return { c, haut };
    };

    // Ligne lue mais nom non conforme : on la relit seule, a d'autres echelles.
    for (const l of lignes) {
      if (valide(l.nom)) continue;
      const { c, haut } = decouper(l.y - m, l.y + m);
      for (const echelle of [undefined, 3, 5, 2.5, 6]) {
        const relu = (await ocr(w, c, null, echelle)).find((r) => Math.abs(r.y + haut - l.y) < m * 0.6 && valide(r.nom));
        if (relu) {
          l.nom = relu.nom;
          l.signature = relu.signature;
          break;
        }
      }
    }

    // Trou entre deux lignes (une ligne entiere non detectee) : on relit l'intervalle seul.
    if (lignes.length >= 3) {
      const ajouts = [];
      for (let i = 1; i < lignes.length; i++) {
        const a = lignes[i - 1].y, b = lignes[i].y;
        if (b - a < pasLigne * 1.6) continue;
        const { c, haut } = decouper(a + pasLigne * 0.5, b - pasLigne * 0.5);
        for (const echelle of [undefined, 3, 5, 2.5, 6]) {
          const trouves = (await ocr(w, c, null, echelle))
            .map((r) => ({ ...r, y: r.y + haut }))
            .filter((r) => r.y - a > pasLigne * 0.6 && b - r.y > pasLigne * 0.6 && valide(r.nom));
          if (trouves.length) {
            ajouts.push(...trouves);
            break;
          }
        }
      }
      if (ajouts.length) {
        lignes.push(...ajouts);
        lignes.sort((x, y) => x.y - y.y);
      }
    }
    return lignes;
  }

  // fichiers : File[] dans l'ordre de defilement. Renvoie les lignes de monture fusionnees.
  async function lireCaptures(fichiers, zone, progression) {
    const w = await demarrerMoteur((m) => progression && progression({ etape: "moteur", ...m }));
    const captures = [];
    for (const [i, f] of fichiers.entries()) {
      progression && progression({ etape: "capture", index: i, total: fichiers.length });
      const img = await chargerImage(f);
      const lignes = await lireSource(w, img, zone);
      // Position de la ligne, pour retrouver un nom illisible : capture et hauteur (px).
      for (const l of lignes) l.position = { capture: i + 1, fichier: f.name, y: Math.round(rectangle(img, zone).sy + l.y) };
      captures.push(lignes);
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

  // Se place a l'instant t et attend que l'image de cet instant soit vraiment affichee.
  // Avec le decodage materiel (Edge, Chrome sous Windows...), l'evenement "seeked" peut
  // arriver avant la nouvelle image : on dessinerait encore l'ancienne. Quand le navigateur
  // le permet, on attend donc aussi requestVideoFrameCallback (avec un delai maximal).
  const attentes = { images: 0, delais: 0 };
  function allerA(video, t) {
    return new Promise((resoudre) => {
      let seeked = false, image = !video.requestVideoFrameCallback, fini = false;
      const finir = () => {
        if (fini || !seeked || !image) return;
        fini = true;
        resoudre();
      };
      if (!image) {
        video.requestVideoFrameCallback(() => { image = true; attentes.images++; finir(); });
      }
      video.onseeked = () => {
        seeked = true;
        if (!image) setTimeout(() => { if (!image) { image = true; attentes.delais++; finir(); } }, 250);
        finir();
      };
      video.currentTime = t;
    });
  }

  // Miniature en niveaux de gris de la zone, pour mesurer le mouvement entre deux instants.
  // Image de la zone en niveaux de gris (pour mesurer le defilement).
  function grisZone(video, zone, ctx) {
    const { sx, sy, sl, sh } = rectangle(video, zone);
    if (ctx.canvas.width !== sl || ctx.canvas.height !== sh) {
      ctx.canvas.width = sl;
      ctx.canvas.height = sh;
    }
    ctx.drawImage(video, sx, sy, sl, sh, 0, 0, sl, sh);
    const p = ctx.getImageData(0, 0, sl, sh).data;
    const g = new Float32Array(sl * sh);
    for (let i = 0, j = 0; i < p.length; i += 4, j++) g[j] = (p[i] + p[i + 1] + p[i + 2]) / 3;
    return { g, l: sl, h: sh };
  }

  // Colonnes comparees : la partie gauche de la zone (les noms), sans la barre de
  // defilement a droite.
  const colonnes = (l) => [Math.floor(l * 0.05), Math.ceil(l * 0.8)];

  // Resume rapide d'une image : chaque ligne de pixels reduite a 32 moyennes de colonnes.
  const BANDES = 32;
  function resumer(im) {
    const [x0, x1] = colonnes(im.l);
    const larg = (x1 - x0) / BANDES;
    const r = new Float32Array(im.h * BANDES);
    for (let y = 0; y < im.h; y++)
      for (let b = 0; b < BANDES; b++) {
        const a = x0 + Math.floor(b * larg), z = x0 + Math.floor((b + 1) * larg);
        let s = 0;
        for (let x = a; x < z; x++) s += im.g[y * im.l + x];
        r[y * BANDES + b] = s / Math.max(1, z - a);
      }
    return { g: r, l: BANDES, h: im.h, x0: 0, x1: BANDES };
  }

  // Ecart moyen entre A decale de s et B : la ligne y de B comparee a la ligne y + s de A.
  // Renvoie null si les deux images se recouvrent trop peu pour ce decalage.
  function ecartDecale(A, B, s) {
    const { l, h } = A;
    const x0 = A.x0 ?? colonnes(l)[0], x1 = A.x1 ?? colonnes(l)[1];
    const y0 = Math.max(0, -s), y1 = Math.min(h, h - s);
    if (y1 - y0 < h * 0.35) return null;
    let somme = 0;
    for (let y = y0; y < y1; y++) {
      const ra = (y + s) * l, rb = y * l;
      for (let x = x0; x < x1; x++) somme += Math.abs(A.g[ra + x] - B.g[rb + x]);
    }
    return somme / ((y1 - y0) * (x1 - x0));
  }

  // Defilement (en pixels) entre deux images successives de la video.
  // Les lignes de la liste se ressemblent : un decalage d'une ligne entiere peut sembler
  // presque aussi bon que le vrai. On cherche donc vite sur les resumes, puis on departage
  // les meilleurs candidats a pleine resolution.
  function mesurerDefilement(prec, cour) {
    const immobile = ecartDecale(prec.resume, cour.resume, 0);
    if (immobile !== null && immobile < 12) return 0;
    const h = cour.im.h, max = Math.floor(h * 0.6);
    const essais = [];
    for (let s = -max; s <= max; s++) {
      const d = ecartDecale(prec.resume, cour.resume, s);
      if (d !== null) essais.push([d, s]);
    }
    essais.sort((a, b) => a[0] - b[0]);
    const candidats = [];
    for (const [, s] of essais) {
      if (candidats.every((c) => Math.abs(c - s) > 2)) candidats.push(s);
      if (candidats.length === 5) break;
    }
    let meilleur = null;
    for (const c of candidats)
      for (let s = c - 1; s <= c + 1; s++) {
        const d = ecartDecale(prec.im, cour.im, s);
        if (d !== null && (!meilleur || d < meilleur[0])) meilleur = [d, s];
      }
    return meilleur ? meilleur[1] : 0;
  }

  // Revient a l'image de la video lue au premier passage. A un instant ou la liste defile,
  // le navigateur peut afficher l'image voisine (deja defilee) : on verifie donc que l'image
  // affichee est bien la meme, sinon on cherche parmi les images voisines celle qui l'est.
  // Renvoie { exacte, image } : exacte = false si aucune image voisine n'est la meme
  // (navigateur dont les sauts dans la video sont imprecis) ; image = l'image affichee.
  async function retrouverImage(video, zone, ctx, t, resume) {
    const IMAGE = 1 / 30;
    let meilleur = null;
    for (const dt of [0, IMAGE, -IMAGE, 2 * IMAGE, -2 * IMAGE, 3 * IMAGE, -3 * IMAGE, 5 * IMAGE, -5 * IMAGE]) {
      const instant = Math.min(Math.max(0, t + dt), Math.max(0, video.duration - 0.05));
      await allerA(video, instant);
      const im = grisZone(video, zone, ctx);
      const cour = { im, resume: resumer(im) };
      const d = ecartDecale(resume, cour.resume, 0);
      if (d !== null && d < 6) return { exacte: true, image: cour };
      if (d !== null && (!meilleur || d < meilleur[0])) meilleur = [d, instant];
    }
    if (meilleur) await allerA(video, meilleur[1]);
    const im = grisZone(video, zone, ctx);
    return { exacte: false, image: { im, resume: resumer(im) } };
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

  // Video de la liste qu'on fait defiler.
  // 1. Recalage : on mesure le defilement entre images successives (tous les `pas` s),
  //    ce qui place chaque image dans la liste complete.
  // 2. Assemblage : on reconstruit la liste complete comme une longue capture, en prenant
  //    pour chaque hauteur l'image la plus immobile (la plus nette) et la plus centree.
  // 3. Lecture : la liste reconstruite est lue par bandes qui se recouvrent.
  // Chaque ligne de la liste n'existe donc qu'une fois et n'est lue qu'une fois.
  async function lireVideo(fichier, zone, progression, pas = 0.25) {
    const signaler = (e) => progression && progression(e);
    const w = await demarrerMoteur((m) => signaler({ etape: "moteur", ...m }));
    const video = await chargerVideo(fichier);
    const duree = video.duration;
    if (!isFinite(duree) || duree <= 0) throw new Error("Duree de la video inconnue.");
    const { sx, sy, sl, sh } = rectangle(video, zone);

    // 1. Recalage
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const temps = [], positions = [], mouvements = [], resumes = [];
    let prec = null, position = 0;
    for (let t = 0; t <= duree + 1e-6; t += pas) {
      const instant = Math.min(t, Math.max(0, duree - 0.05));
      await allerA(video, instant);
      const im = grisZone(video, zone, ctx);
      const cour = { im, resume: resumer(im) };
      const s = prec ? mesurerDefilement(prec, cour) : 0;
      position += s;
      temps.push(instant);
      positions.push(position);
      mouvements.push(Math.abs(s));
      prec = cour;
      resumes.push(cour.resume);
      signaler({ etape: "defilement", temps: instant, duree });
    }
    const n = temps.length;
    const min = Math.min(...positions);
    for (let i = 0; i < n; i++) positions[i] -= min;
    const total = Math.max(...positions) + sh;

    // 2. Assemblage : pour chaque bloc de 4 px de la liste, l'image a utiliser.
    const flou = (i) => mouvements[i] + (i + 1 < n ? mouvements[i + 1] : 0);
    // Une image prise pendant que la liste bouge peut etre prise au milieu de l'animation
    // du defilement (lignes floues, ou image a moitie mise a jour). Elle est nette si elle
    // est identique a l'image 0,1 s avant ou apres. On ne verifie que les images ou la liste
    // a bouge : les autres sont identiques a leurs voisines.
    const nette = new Array(n).fill(true);
    for (let i = 0; i < n; i++) {
      if (!flou(i)) continue;
      nette[i] = false;
      for (const dt of [0.1, -0.1]) {
        const t = temps[i] + dt;
        if (t < 0 || t > duree - 0.05) continue;
        await allerA(video, t);
        const d = ecartDecale(resumes[i], resumer(grisZone(video, zone, ctx)), 0);
        if (d !== null && d < 6) {
          nette[i] = true;
          break;
        }
      }
      signaler({ etape: "defilement", temps: temps[i], duree });
    }
    const BLOC = 4;
    const morceaux = Array.from({ length: n }, () => []);
    const imageDuBloc = [];
    for (let Y = 0; Y < total; Y += BLOC) {
      const h = Math.min(BLOC, total - Y);
      let choix = -1, score = Infinity;
      for (let i = 0; i < n; i++) {
        if (positions[i] > Y || Y + h > positions[i] + sh) continue;
        // Image nette d'abord ; puis la plus centree : le jeu estompe les lignes au bord de
        // la fenetre de la liste ; enfin la plus immobile.
        const sc = (nette[i] ? 0 : 1e7) + Math.abs(Y + h / 2 - (positions[i] + sh / 2)) + flou(i) * 0.01;
        if (sc < score) {
          score = sc;
          choix = i;
        }
      }
      if (choix < 0) continue;
      imageDuBloc[Y / BLOC] = choix;
      const m = morceaux[choix], dernier = m[m.length - 1];
      if (dernier && dernier[1] === Y) dernier[1] = Y + h;
      else m.push([Y, Y + h]);
    }

    const BANDE = 1500, MARGE = 200;
    const bandes = [];
    for (let debut = 0; debut < total; debut += BANDE) {
      const a = Math.max(0, debut - MARGE), b = Math.min(total, debut + BANDE + MARGE);
      const c = document.createElement("canvas");
      c.width = sl;
      c.height = b - a;
      const cx = c.getContext("2d");
      cx.fillStyle = "#000";
      cx.fillRect(0, 0, c.width, c.height);
      bandes.push({ a, b, canvas: c, ctx: cx });
    }
    const vraiTemps = temps.slice(), positionsCollees = positions.slice();
    let corrections = 0;
    const utiles = morceaux.map((m, i) => (m.length ? i : -1)).filter((i) => i >= 0);
    // Derniere image collee, avec sa position (sure) dans la liste.
    let precedente = null;
    for (const [k, i] of utiles.entries()) {
      const r = await retrouverImage(video, zone, ctx, temps[i], resumes[i]);
      vraiTemps[i] = video.currentTime;
      signaler({ etape: "assemblage", index: k, total: utiles.length });
      // Image differente de celle du premier passage : on mesure sa vraie position par
      // rapport a l'image collee juste avant, au lieu de la coller une ligne trop haut ou trop bas.
      let pos = positions[i];
      if (!r.exacte && precedente) {
        pos = precedente.position + mesurerDefilement(precedente, r.image);
        corrections++;
      }
      positionsCollees[i] = pos;
      for (const [Y0, Y1] of morceaux[i])
        for (const bd of bandes) {
          const a = Math.max(Y0, bd.a, pos), b = Math.min(Y1, bd.b, pos + sh);
          if (a >= b) continue;
          bd.ctx.drawImage(video, sx, sy + (a - pos), sl, b - a, 0, a - bd.a, sl, b - a);
        }
      precedente = { ...r.image, position: pos };
    }
    URL.revokeObjectURL(video.src);

    // 3. Lecture des bandes ; une ligne vue dans deux bandes (recouvrement) ne compte qu'une fois.
    const lignes = [];
    for (const [k, bd] of bandes.entries()) {
      signaler({ etape: "lecture", index: k, total: bandes.length });
      for (const l of await lireSource(w, bd.canvas, null)) lignes.push({ ...l, y: bd.a + l.y });
    }
    lignes.sort((p, q) => p.y - q.y);
    const ecarts = [];
    for (let i = 1; i < lignes.length; i++) ecarts.push(lignes[i].y - lignes[i - 1].y);
    const pasLigne = mediane(ecarts.filter((e) => e > 10)) || 40;
    const resultat = [];
    for (const l of lignes) {
      const d = resultat[resultat.length - 1];
      // Meme ligne lue dans deux bandes qui se recouvrent : meme hauteur, a quelques pixels pres.
      if (d && l.y - d.y < pasLigne * 0.3) {
        if (Noms.normaliser(d.nom) === null && Noms.normaliser(l.nom) !== null) resultat[resultat.length - 1] = l;
      } else resultat.push(l);
    }
    // Position de chaque ligne dans la video, pour retrouver un nom illisible :
    // instant de l'image utilisee et hauteur de la ligne dans cette image (px).
    for (const l of resultat) {
      const i = imageDuBloc[Math.min(imageDuBloc.length - 1, Math.max(0, Math.floor(l.y / BLOC)))];
      if (i !== undefined) l.position = { temps: vraiTemps[i], y: Math.round(sy + l.y - positionsCollees[i]) };
    }
    // Diagnostic (non affiche) : instants lus et position de chaque image dans la liste.
    resultat.diagnostic = { temps, positions, hauteur: total, attentes: { ...attentes }, corrections };
    return resultat;
  }
  const api = { analyserLigne, analyserCapture, fusionner, lireCaptures, lireVideo, apercuVideo };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else racine.Lecture = api;
})(this);
