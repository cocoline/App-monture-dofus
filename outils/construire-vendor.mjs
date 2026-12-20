// Outil de developpement (Node) : regenere vendor/ a partir des paquets npm.
// L'application elle-meme n'en a pas besoin : elle s'ouvre directement dans le navigateur.
//   npm i --no-save tesseract.js@7.0.0 @tesseract.js-data/eng
//   node outils/construire-vendor.mjs
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";

const nm = process.argv[2] || "node_modules";
const lire = (p) => readFileSync(`${nm}/${p}`, "utf8");

copyFileSync(`${nm}/tesseract.js/dist/tesseract.min.js`, "vendor/tesseract.min.js");
copyFileSync(`${nm}/tesseract.js/LICENSE.md`, "vendor/LICENSE-tesseract.js.md");

// Correctif : avec une langue fournie en memoire ({code, data}), tesseract.js 7.0.0
// initialise l'API avec `data` au lieu de `code`.
let worker = lire("tesseract.js/dist/worker.min.js");
const avant = 'return"string"==typeof t?t:t.data}';
if (worker.split(avant).length !== 2) throw new Error("Correctif du worker introuvable");
worker = worker.replace(avant, 'return"string"==typeof t?t:t.code}');

const core = lire("tesseract.js-core/tesseract-core-simd-lstm.wasm.js");
writeFileSync(
  "vendor/tesseract-ressources.js",
  "/*! tesseract.js 7.0.0 worker + tesseract.js-core 7.0.0 (Apache-2.0) */\n" +
    `window.TESSERACT_SOURCES={worker:${JSON.stringify(worker)},core:${JSON.stringify(core)}};\n`
);

const eng = readFileSync(`${nm}/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz`);
writeFileSync(
  "vendor/eng-traineddata.js",
  "/*! tessdata_best eng (Apache-2.0) */\n" + `window.TESSERACT_ENG_GZ_B64="${eng.toString("base64")}";\n`
);
console.log("vendor/ regenere");
