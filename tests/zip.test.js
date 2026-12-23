const test = require("node:test");
const assert = require("node:assert");
const { creerZip, crc32 } = require("../js/zip.js");

test("crc32", async () => {
  assert.strictEqual(await crc32(new Blob(["123456789"])), 0xcbf43926);
});

test("archive lisible : en-tetes et contenu", async () => {
  const video = new Blob([new Uint8Array(100000).map((_, i) => i * 7)]);
  const zip = new Uint8Array(await (await creerZip([{ nom: "vidéo.mp4", contenu: video }, { nom: "illisibles.txt", contenu: "Ligne 3 : XYZ\r\n" }])).arrayBuffer());
  const dv = new DataView(zip.buffer);
  assert.strictEqual(dv.getUint32(0, true), 0x04034b50);
  const fin = zip.length - 22;
  assert.strictEqual(dv.getUint32(fin, true), 0x06054b50);
  assert.strictEqual(dv.getUint16(fin + 10, true), 2);
  // Le contenu du premier fichier suit son en-tete, tel quel.
  const nom = dv.getUint16(26, true);
  assert.deepStrictEqual(zip.slice(30 + nom, 30 + nom + 100000), new Uint8Array(await video.arrayBuffer()));
});
