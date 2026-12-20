// Tests des regles (Node, outil de developpement) : node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const Noms = require("../js/noms.js");
global.Noms = Noms;
const Lecture = require("../js/lecture.js");

test("noms valides / invalides", () => {
  assert.ok(Noms.nomValide("FORPOORORPOPO"));
  assert.ok(Noms.nomValide("MININSAUVSAUV"));
  assert.ok(Noms.nomValide("MAMDODOAMAMAM"));
  assert.ok(!Noms.nomValide("XORPOORORPOPO"));
  assert.ok(!Noms.nomValide("FZZPOORORPOPO"));
  assert.ok(!Noms.nomValide("FORPOSAUVPOPO"));
});

test("normalisation et noms coupes", () => {
  assert.equal(Noms.normaliser(" forpo-oror popo "), "FORPOORORPOPO");
  assert.equal(Noms.normaliser("FÓRPOORORPOPO"), "FORPOORORPOPO");
  assert.equal(Noms.normaliser("FORPOORORPO…"), "FORPOORORORPO");
  assert.equal(Noms.normaliser("FORPOORORPO..."), "FORPOORORORPO");
  assert.equal(Noms.normaliser("MININSAUVS…"), "MININSAUVSAUV");
  assert.equal(Noms.normaliser("FORPOOR…"), null);
});

test("resultat : doublons gardes, ordre, illisibles", () => {
  assert.deepEqual(Noms.construireResultat(["FORPOORORPOPO", "FORPOORORPOPO", "F??POORORPOPO"], []), {
    mounts: ["FORPOORORPOPO", "FORPOORORPOPO"],
    illisibles: ["F??POORORPOPO"],
  });
});

test("analyse d'une ligne OCR", () => {
  assert.deepEqual(Lecture.analyserLigne("FORPOORORPOPO GEN. 4 100"), { nom: "FORPOORORPOPO", signature: "FORPOORORPOPO 4 100" });
  assert.equal(Lecture.analyserLigne("FORPOORORPO… GEN. 4 12").nom, "FORPOORORPO…");
  assert.equal(Lecture.analyserLigne("FORPOORORPO GEN. 4").nom, "FORPOORORPO…"); // ellipse non lue
  assert.equal(Lecture.analyserLigne("F0RP0ORORPOPO").nom, "FORPOORORPOPO"); // 0 lu a la place de O
  assert.equal(Lecture.analyserLigne("MONTURES DE L ETABLE"), null);
  assert.equal(Lecture.analyserLigne("GEN. 4"), null);
});

test("fusion des captures qui se chevauchent", () => {
  const l = (nom, niv) => ({ nom, signature: `${nom} 4 ${niv}` });
  const a = [l("FORPOORORPOPO", 1), l("MININSAUVSAUV", 2), l("MININSAUVSAUV", 3)];
  const b = [l("MININSAUVSAUV", 2), l("MININSAUVSAUV", 3), l("FAMAMAMAMAMAM", 5)];
  assert.deepEqual(Lecture.fusionner([a, b]).map((x) => x.signature.split(" ")[2]), ["1", "2", "3", "5"]);
  // deux montures identiques sans chevauchement : on garde les deux
  assert.equal(Lecture.fusionner([[l("FORPOORORPOPO", 1)], [l("FORPOORORPOPO", 9)]]).length, 2);
});

test("fusion video : une ligne mal lue n'empeche pas de reconnaitre le chevauchement", () => {
  const l = (nom) => ({ nom, signature: nom });
  const a = ["FAAAAAAAAAAAA", "FBBBBBBBBBBBB", "FCCCCCCCCCCCC", "FDDDDDDDDDDDD", "FEEEEEEEEEEEE"].map(l);
  const b = ["FBBBBBBBBBBBB", "FCCCCCCCCCCCX", "FDDDDDDDDDDDD", "FEEEEEEEEEEEE", "FGGGGGGGGGGGG"].map(l);
  assert.equal(Lecture.fusionner([a, b], true).length, 6);
  assert.equal(Lecture.fusionner([a, b]).length, 10); // captures : correspondance exacte
});
