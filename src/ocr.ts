// Lecture des pages scannées d'un PDF : reconnaissance de texte faite sur l'ordinateur, sans Internet.
import type { PDFPageProxy } from "pdfjs-dist";
import { createWorker, PSM, type Worker } from "tesseract.js";
import { enBouts, MONTANT, voter, type Bout, type LigneOcr } from "./tableau.ts";

export const MOTEURS = new URL("/moteurs/", location.href).href;

const ouvrirMoteur = async (): Promise<Worker> => {
  const w = await createWorker("fra", 1, {
    workerPath: `${MOTEURS}tesseract.js`, corePath: `${MOTEURS}tesseract-core.js`, langPath: MOTEURS,
    workerBlobURL: false, cacheMethod: "none", errorHandler: () => {},
  });
  await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
  return w;
};

/** Nettoie l'image : filets des tableaux effacés (lus sinon comme des chiffres ou des lettres), puis grain du scanner lissé. */
function preparer(toile: HTMLCanvasElement, lissage: number) {
  const c = toile.getContext("2d", { willReadFrequently: true })!, { width: l, height: h } = toile;
  const image = c.getImageData(0, 0, l, h), p = image.data, gris = new Uint8Array(l * h), histo = new Uint32Array(256);
  for (let i = 0; i < gris.length; i++) histo[gris[i] = (p[4 * i] * 77 + p[4 * i + 1] * 150 + p[4 * i + 2] * 29) >> 8]++;
  // Papier : la teinte claire la plus fréquente. Encre : nettement plus sombre.
  let papier = 255;
  for (let v = 128; v < 256; v++) if (histo[v] > histo[papier]) papier = v;
  const seuil = papier * 0.7, long = Math.round(Math.max(l, h) / 35), filet = new Uint8Array(l * h);
  // Une suite sombre plus longue que n'importe quelle lettre est un filet. `pas` avance le long de la ligne, `saut` passe à la suivante.
  const chercher = (nl: number, nh: number, pas: number, saut: number) => {
    for (let a = 1; a < nh - 1; a++) for (let b = 0, debut = -1, trou = 0; b <= nl; b++) {
      if (b < nl && gris[a * saut + b * pas] < seuil) { if (debut < 0) debut = b; trou = 0; }
      else if (debut >= 0 && (b === nl || ++trou > 1)) {
        if (b - debut > long) for (let k = debut; k < b; k++) for (let e = -1; e <= 1; e++) filet[(a + e) * saut + k * pas] = 1;
        debut = -1; trou = 0;
      }
    }
  };
  chercher(l, h, 1, l); chercher(h, l, l, 1);
  for (let i = 0; i < gris.length; i++) if (filet[i]) gris[i] = papier;
  // Flou gaussien fait à la main : le filtre du canevas manque à certains moteurs.
  let de = gris, vers = new Uint8Array(l * h);
  for (const d of [1, l, 1, l, 1, l].slice(0, 2 * lissage)) {
    vers.set(de);
    for (let i = 2 * d; i < de.length - 2 * d; i++) vers[i] = (de[i - 2 * d] + 4 * de[i - d] + 6 * de[i] + 4 * de[i + d] + de[i + 2 * d] + 8) >> 4;
    [de, vers] = [vers, de];
  }
  for (let i = 0; i < de.length; i++) p[4 * i] = p[4 * i + 1] = p[4 * i + 2] = de[i];
  c.putImageData(image, 0, 0);
}

async function lireSens(w: Worker, page: PDFPageProxy, sens: number, dpi = 300, lissage = 2): Promise<{ lignes: LigneOcr[]; echelle: number; note: number }> {
  const nu = page.getViewport({ scale: 1 }), long = Math.max(nu.width, nu.height);
  // Certains scanners déclarent des pages géantes ou minuscules : on les ramène à une page A4.
  const taille = long > 500 && long < 1300 ? 1 : 842 / long;
  const echelle = dpi / 72;
  const vue = page.getViewport({ scale: taille * echelle, rotation: (page.rotate + sens) % 360 });
  const toile = document.createElement("canvas");
  toile.width = Math.ceil(vue.width); toile.height = Math.ceil(vue.height);
  try {
    await page.render({ canvas: toile, viewport: vue, background: "white" }).promise;
    preparer(toile, lissage);
    const { data } = await w.recognize(toile, { rotateAuto: true }, { blocks: true, text: false });
    const lignes = (data.blocks ?? []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines);
    const mots = lignes.flatMap((l) => l.words).filter((m) => /[\p{L}\d]{2}/u.test(m.text));
    return { lignes, echelle, note: mots.length ? mots.reduce((s, m) => s + m.confidence, 0) / mots.length : 0 };
  } finally { toile.width = toile.height = 0; }
}

/** Lit les pages données. Plusieurs moteurs travaillent en parallèle sur les documents longs. */
export async function lireScans(pages: PDFPageProxy[], avance: (faites: number) => void): Promise<Bout[][]> {
  const sortie: Bout[][] = pages.map(() => []);
  let suivante = 0, faites = 0, habituel = 0;
  const travailler = async () => {
    const w = await ouvrirMoteur();
    try {
      while (suivante < pages.length) {
        const i = suivante++;
        let sens = habituel, mieux = await lireSens(w, pages[i], sens);
        // Lecture mauvaise : la page a peut-être été scannée de côté ou à l'envers.
        if (mieux.note < 65) for (const s of [0, 90, 270, 180]) {
          if (s === habituel || mieux.note >= 75) continue;
          const r = await lireSens(w, pages[i], s);
          if (r.note > mieux.note) { mieux = r; sens = s; }
        }
        if (mieux.note >= 75) habituel = sens;
        sortie[i] = enBouts(mieux.lignes, mieux.echelle);
        // Page de chiffres : deux lectures à des finesses différentes, dont les erreurs ne tombent pas aux mêmes endroits, et une troisième pour les départager.
        if (sortie[i].filter((b) => MONTANT.test(b.texte)).length >= 8) {
          const f = await lireSens(w, pages[i], sens, 400, 2), fine = enBouts(f.lignes, f.echelle), deux = voter(fine, [sortie[i]]);
          if (deux.some((b) => b.doute)) {
            const g = await lireSens(w, pages[i], sens, 500, 3);
            sortie[i] = voter(fine, [sortie[i], enBouts(g.lignes, g.echelle)]);
          } else sortie[i] = deux;
        }
        avance(++faites);
      }
    } finally { await w.terminate(); }
  };
  const moteurs = Math.min(pages.length, 4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
  await Promise.all(Array.from({ length: moteurs }, travailler));
  return sortie;
}
