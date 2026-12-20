// Normalisation et validation des noms de montures (13 lettres).
// Format : SEXE (M/F) + COULEUR (4) + 1er PARENT (4) + 2e PARENT (4).
// Une monture capturee porte SAUVSAUV a la place des deux parents.
(function (racine) {
  "use strict";

  const CODES_COULEUR = {
    EB: "Ebene",
    IN: "Indigo",
    OR: "Orchidee",
    PO: "Pourpre",
    AM: "Amande",
    IV: "Ivoire",
    RO: "Roux",
    TU: "Turquoise",
    EM: "Emeraude",
    PR: "Prune",
    DO: "Dore",
    AT: "Amethyste",
    JA: "Jade",
    RU: "Rubis",
    SA: "Saphir",
  };

  const SAUVAGE = "SAUV";
  // Marques de troncature que le jeu (ou la transcription) peut produire.
  const TRONCATURE = /(\u2026|\.{2,})\s*$/;

  // Un bloc de 4 lettres = deux codes de 2 lettres (unie : AMAM, bicolore : AMDO/DOAM).
  function couleurValide(bloc) {
    return bloc.length === 4 && bloc.slice(0, 2) in CODES_COULEUR && bloc.slice(2) in CODES_COULEUR;
  }

  function nomValide(nom) {
    if (nom.length !== 13 || !"MF".includes(nom[0])) return false;
    const couleur = nom.slice(1, 5), p1 = nom.slice(5, 9), p2 = nom.slice(9, 13);
    if (!couleurValide(couleur)) return false;
    if (p1 === SAUVAGE && p2 === SAUVAGE) return true;
    return couleurValide(p1) && couleurValide(p2);
  }

  // Majuscules, sans accent, sans espace ni tiret. Renvoie [texte, tronque].
  function nettoyer(brut) {
    let texte = String(brut).trim();
    const tronque = TRONCATURE.test(texte);
    texte = texte.replace(TRONCATURE, "");
    texte = texte.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    texte = texte.replace(/[\s\-_]/g, "").toUpperCase();
    return [texte, tronque];
  }

  // Renvoie le nom normalise a 13 lettres, ou null s'il est illisible / hors format.
  function normaliser(brut) {
    let [texte, tronque] = nettoyer(brut);
    if (!/^[A-Z]+$/.test(texte)) return null;

    if (tronque) {
      // Nom coupe : le 2e parent est illisible, on le remplace par la couleur
      // de la monture. Il faut au moins SEXE + COULEUR + 1er PARENT lisibles.
      if (texte.length < 9) return null;
      const sexe = texte[0], couleur = texte.slice(1, 5), p1 = texte.slice(5, 9);
      // Monture capturee coupee (ex. "MININSAUVS…") : les deux parents sont SAUV.
      const p2 = p1 === SAUVAGE ? SAUVAGE : couleur;
      texte = sexe + couleur + p1 + p2;
    }
    return nomValide(texte) ? texte : null;
  }

  // Applique les regles a la transcription et produit le JSON final.
  function construireResultat(lignes, illisiblesModele) {
    const mounts = [], illisibles = [];
    for (const brut of lignes || []) {
      const nom = normaliser(brut);
      if (nom === null) illisibles.push(String(brut).trim());
      else mounts.push(nom);
    }
    for (const s of illisiblesModele || []) {
      if (String(s).trim()) illisibles.push(String(s).trim());
    }
    return { mounts, illisibles };
  }

  const api = { CODES_COULEUR, nomValide, normaliser, construireResultat };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else racine.Noms = api;
})(this);
