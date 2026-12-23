// Creation d'une archive .zip dans le navigateur, sans bibliotheque ni connexion.
// Les fichiers sont stockes sans compression (une video est deja compressee) :
// le contenu n'est jamais charge en entier en memoire, il est lu par morceaux
// pour calculer son CRC, puis l'archive est assemblee comme un Blob.
(function (racine) {
  "use strict";

  const TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    TABLE[n] = c >>> 0;
  }

  async function crc32(blob) {
    let crc = 0xffffffff;
    const lecteur = blob.stream().getReader();
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      for (let i = 0; i < value.length; i++) crc = TABLE[(crc ^ value[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function dateDos(d) {
    const heure = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const jour = (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { heure, jour };
  }

  // fichiers : [{ nom, contenu }] ; contenu = Blob/File ou texte.
  // Renvoie un Blob "application/zip".
  async function creerZip(fichiers, date = new Date()) {
    const enc = new TextEncoder();
    const { heure, jour } = dateDos(date);
    const parties = [], central = [];
    let decalage = 0;
    for (const f of fichiers) {
      const contenu = typeof f.contenu === "string" ? new Blob([enc.encode(f.contenu)]) : f.contenu;
      const nom = enc.encode(f.nom);
      const taille = contenu.size;
      if (taille >= 0xffffffff || decalage + taille >= 0xffffffff) throw new Error("Archive trop grande (4 Go au plus).");
      const crc = await crc32(contenu);

      const entete = new DataView(new ArrayBuffer(30));
      entete.setUint32(0, 0x04034b50, true);
      entete.setUint16(4, 20, true);
      entete.setUint16(6, 0x0800, true); // noms en UTF-8
      entete.setUint16(8, 0, true); // stocke, sans compression
      entete.setUint16(10, heure, true);
      entete.setUint16(12, jour, true);
      entete.setUint32(14, crc, true);
      entete.setUint32(18, taille, true);
      entete.setUint32(22, taille, true);
      entete.setUint16(26, nom.length, true);
      entete.setUint16(28, 0, true);
      parties.push(entete.buffer, nom, contenu);

      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true);
      c.setUint16(12, heure, true);
      c.setUint16(14, jour, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, taille, true);
      c.setUint32(24, taille, true);
      c.setUint16(28, nom.length, true);
      c.setUint32(42, decalage, true);
      central.push(c.buffer, nom);
      decalage += 30 + nom.length + taille;
    }
    const tailleCentral = central.reduce((s, p) => s + p.byteLength, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true);
    fin.setUint16(8, fichiers.length, true);
    fin.setUint16(10, fichiers.length, true);
    fin.setUint32(12, tailleCentral, true);
    fin.setUint32(16, decalage, true);
    return new Blob([...parties, ...central, fin.buffer], { type: "application/zip" });
  }

  const api = { creerZip, crc32 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else racine.Zip = api;
})(this);
