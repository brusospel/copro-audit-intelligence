// Ouvre un fichier choisi par l'utilisateur et en sort un ou plusieurs tableaux de texte.
import type { PDFPageProxy } from "pdfjs-dist";
import { strFromU8, unzipSync } from "fflate";
import { lireEtatDepenses } from "./etatdepenses.ts";
import { sansAccent } from "./format.ts";
import { lireCsv, lireDate, lireOfx, lireQif, type Nature } from "./lecture.ts";
import { pdfImage } from "./pdf.ts";
import { lirePeriode, pagesChiffrees, reperer, type Periode, type Section } from "./sections.ts";
import { enTableau, retablirVirgules, sensDuTexte, type Bout } from "./tableau.ts";
import { lireXls } from "./xls.ts";

/** `scan` : pages lues par reconnaissance de texte, et cases chiffrées incertaines, « ligne:colonne ». */
export interface Scan { pages: number; doutes: Set<string> }
export interface Feuille { nom: string; lignes: string[][]; scan?: Scan; nature?: Nature; annexe?: boolean; periode?: Periode }
/** texte : le document entier, ligne par ligne. erreur : pourquoi aucun tableau n'a pu en être tiré. */
export interface Ouvert { octets: Uint8Array<ArrayBuffer>; feuilles: Feuille[]; texte: string; erreur?: string }
export type Avance = (faites: number, total: number) => void;

/** « AB12 » donne 27 : rang de la colonne, à partir de zéro. */
const colonne = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

export function lireXlsx(octets: Uint8Array): Feuille[] {
  // On ne décompresse que le texte utile, avec une limite contre les fichiers piégés.
  const zip = unzipSync(octets, { filter: (f) => /^xl\/(workbook\.xml|styles\.xml|sharedStrings\.xml|worksheets\/[^/]+\.xml|_rels\/workbook\.xml\.rels)$/.test(f.name) && f.originalSize < 250e6 });
  const xml = (n: string) => (zip[n] ? new DOMParser().parseFromString(strFromU8(zip[n]), "application/xml") : null);
  const tous = (r: Document | Element | null, n: string) => (r ? [...r.getElementsByTagNameNS("*", n)] : []);
  const classeur = xml("xl/workbook.xml");
  if (!classeur) throw new Error("Ce fichier n'est pas un classeur Excel lisible.");
  const textes = tous(xml("xl/sharedStrings.xml"), "si").map((s) => tous(s, "t").filter((t) => t.parentElement?.localName !== "rPh").map((t) => t.textContent).join(""));
  const styles = xml("xl/styles.xml");
  const formats = new Map(tous(styles, "numFmt").map((f) => [f.getAttribute("numFmtId"), f.getAttribute("formatCode") ?? ""]));
  const dates = tous(tous(styles, "cellXfs")[0] ?? null, "xf").map((x) => {
    const id = x.getAttribute("numFmtId") ?? "0";
    return (+id >= 14 && +id <= 22) || /[dyj]/i.test((formats.get(id) ?? "").replace(/\[[^\]]*\]|"[^"]*"|\\./g, ""));
  });
  const decalage = tous(classeur, "workbookPr")[0]?.getAttribute("date1904") === "1" ? 1462 : 0;
  const cibles = new Map(tous(xml("xl/_rels/workbook.xml.rels"), "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target") ?? ""]));
  return tous(classeur, "sheet").map((s) => {
    const cible = cibles.get(s.getAttribute("r:id")) ?? "";
    const lignes = tous(xml(cible.startsWith("/") ? cible.slice(1) : `xl/${cible}`), "row").map((r) => {
      const l: string[] = [];
      tous(r, "c").forEach((c, k) => {
        const v = tous(c, "v")[0]?.textContent ?? "", type = c.getAttribute("t"), ref = c.getAttribute("r");
        let texte = v;
        if (type === "s") texte = textes[+v] ?? "";
        else if (type === "inlineStr") texte = tous(c, "t").map((t) => t.textContent).join("");
        else if (v && (!type || type === "n")) {
          if (dates[+(c.getAttribute("s") ?? -1)]) texte = new Date((Math.floor(+v) + decalage - 25569) * 864e5).toISOString().slice(0, 10);
          // Deux décimales au plus : 12.3400000001 est un reste de calcul.
          else if (/[.eE]/.test(v)) texte = (+v).toFixed(2).replace(".", ",");
        }
        l[ref ? colonne(ref) : k] = texte.replace(/\s+/g, " ").trim();
      });
      return Array.from(l, (x) => x ?? "");
    }).filter((l) => l.some(Boolean));
    return { nom: s.getAttribute("name") ?? "Feuille", lignes };
  }).filter((f) => f.lignes.length);
}

type Pdfjs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
/** Part de la page couverte par des images, et présence d'un texte invisible posé par le logiciel du scanner. */
async function examiner(page: PDFPageProxy, { OPS, Util }: Pdfjs): Promise<{ image: number; cache: boolean }> {
  const { fnArray, argsArray } = await page.getOperatorList();
  const images = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  const pile: number[][] = [];
  let m = [1, 0, 0, 1, 0, 0], aire = 0;
  fnArray.forEach((f, i) => {
    if (f === OPS.save) pile.push(m);
    else if (f === OPS.restore) m = pile.pop() ?? m;
    else if (f === OPS.transform) m = Util.transform(m, Array.from(argsArray[i] as ArrayLike<number>));
    else if (f === OPS.paintFormXObjectBegin) { pile.push(m); if (argsArray[i][0]) m = Util.transform(m, Array.from(argsArray[i][0] as ArrayLike<number>)); }
    else if (f === OPS.paintFormXObjectEnd) m = pile.pop() ?? m;
    else if (images.has(f)) aire += Math.abs(m[0] * m[3] - m[1] * m[2]);
  });
  const [x0, y0, x1, y1] = page.view;
  return { image: aire / ((x1 - x0) * (y1 - y0)), cache: fnArray.some((f, i) => (f === OPS.setTextRenderingMode && argsArray[i][0] === 3)
    // Aperçu, sur Mac, pose son texte en noir mais totalement transparent.
    || (f === OPS.setGState && (argsArray[i][0] as [string, unknown][]).some(([k, v]) => k === "ca" && v === 0))) };
}

async function lirePdf(octets: Uint8Array, nom: string, avance?: Avance): Promise<Omit<Ouvert, "octets">> {
  // Version « legacy » : la version courante exige WebKit 18.2 ou plus. Celle-ci accepte aussi les moteurs plus anciens.
  const [pdfjs, { lireScans, MOTEURS }] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("./ocr.ts")]);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).href;
  const tache = pdfjs.getDocument({ data: octets, wasmUrl: MOTEURS });
  try {
    const doc = await tache.promise;
    const pages: Bout[][] = [], scans: PDFPageProxy[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const contenu = await page.getTextContent();
      // Tableau imprimé de côté : on tourne la page dans le sens de la majorité du texte.
      const vue = page.getViewport({ scale: 1, rotation: sensDuTexte(contenu.items.flatMap((i) => ("str" in i && i.str.trim() ? [{ transform: i.transform, signes: i.str.length }] : [])), page.rotate) });
      const bouts = contenu.items.flatMap((i) => {
        if (!("str" in i)) return [];
        // Coordonnées après rotation : les pages en paysage restent lisibles.
        const [x, y] = vue.convertToViewportPoint(i.transform[4], i.transform[5]);
        return [{ x, fin: x + i.width, y, texte: i.str }];
      });
      pages.push(bouts);
      // Page scannée : pas de texte, juste un tampon sur une grande image, ou le texte caché d'un scanner, trop peu fiable pour des comptes.
      const signes = bouts.reduce((s, b) => s + b.texte.trim().length, 0);
      const vu = signes < 10 ? null : await examiner(page, pdfjs);
      if (!vu || (vu.image > 0.5 && (vu.cache || signes < 200))) scans.push(page);
    }
    if (scans.length) {
      avance?.(0, scans.length);
      const lus = await lireScans(scans, (n) => avance?.(n, scans.length));
      // Une page blanche, ou sans rien de lisible, garde le peu de texte qu'elle avait.
      scans.forEach((p, k) => { if (lus[k].length) pages[p.pageNumber - 1] = lus[k]; });
    }
    if (pages.flat().filter((b) => b.texte.trim()).length < 5) throw new Error("Aucun texte lisible dans ce PDF scanné. Refaites le scan bien à plat, en 300 points par pouce, ou demandez le PDF d'origine.");
    const texte = pages.flatMap((p) => enTableau([p])).map((l) => l.filter(Boolean).join(" ")).join("\n");
    try { return { feuilles: decouper(pages, new Set(scans.map((p) => p.pageNumber - 1)), nom), texte }; }
    catch (e) { return { feuilles: [], texte, erreur: (e as Error).message }; }
  } catch (e) {
    if (e instanceof Error && e.name === "PasswordException") throw new Error("Ce PDF est protégé par un mot de passe. Enregistrez-en une copie sans mot de passe.");
    if (e instanceof Error && e.name === "InvalidPDFException") throw new Error("Ce PDF est abîmé ou incomplet.");
    throw e;
  } finally { await tache.destroy(); }
}

/** Un tableau par partie utile du document, ou le document entier s'il ne contient qu'un tableau. */
function decouper(pages: Bout[][], scans: Set<number>, nom: string): Feuille[] {
  const toutes = pages.map((_, i) => i);
  let parties: Partial<Section>[] = reperer(pages);
  if (!parties.length && pages.length > 3) {
    const g = pagesChiffrees(pages);
    if (!g.length) throw new Error("Aucun tableau de comptes trouvé. L'application cherche un grand livre, un état des dépenses, un relevé de banque, un budget (annexe 2 ou 3) ou la situation des copropriétaires.");
    if (g.flat().length < pages.length * 0.6) parties = g.map((p) => ({ titre: "Tableau", pages: p }));
  }
  // Un seul tableau qui occupe presque tout le document : on garde toutes les pages.
  if (!parties.length || (parties.length === 1 && parties[0].pages!.length >= pages.length * 0.6)) parties = [{ ...parties[0], titre: undefined, nature: parties[0]?.annexe && "budget", pages: toutes }];
  const feuilles = parties.map(({ titre, nature, annexe, pages: n }): Feuille => {
    const doutes = new Set<string>(), lues = n!.filter((i) => scans.has(i)).length, lignes = enTableau(n!.map((i) => pages[i]), doutes);
    if (lues) retablirVirgules(lignes, doutes);
    // Scan dont les colonnes n'ont pas été retrouvées : on relit les écritures ligne par ligne.
    let tableau = lignes;
    if (lues && (nature ?? "ecritures") === "ecritures" && /depenses/.test(sansAccent(titre ?? ""))) {
      const bonnes = lignes.filter((l) => l.some((c) => lireDate(c)) && l.some((c) => /\d[.,]\d\d$/.test(c))).length;
      // La première page d'un état scanné a souvent un titre illisible : elle n'est alors dans aucune partie, on la reprend.
      const avant = n![0] - 1, orpheline = avant >= 0 && scans.has(avant) && !parties.some((p) => p.pages!.includes(avant)) ? [avant] : [];
      const texte = lireEtatDepenses([...orpheline, ...n!].flatMap((i) => enTableau([pages[i]]).map((l) => l.filter(Boolean).join(" "))));
      if (texte && texte.length > 5 && texte.length - 1 > bonnes * 1.5) { tableau = texte; doutes.clear(); }
    }
    const ou = n!.length > 1 ? `pages ${n![0] + 1} à ${n!.at(-1)! + 1}` : `page ${n![0] + 1}`;
    return { nom: titre ? `${titre} (${ou}), ${nom}` : nom, lignes: tableau, nature: nature ?? undefined, annexe: !!annexe, periode: lirePeriode(lignes), scan: lues ? { pages: lues, doutes } : undefined };
  });
  // Les pièces d'une même convocation portent sur le même exercice ; l'annexe, qui en cite plusieurs, passe en dernier.
  const commune = (feuilles.find((f) => f.periode && !f.annexe) ?? feuilles.find((f) => f.periode))?.periode;
  return feuilles.map((f) => ({ ...f, periode: f.annexe ? commune : f.periode ?? commune }));
}

/** Une photo devient un PDF d'une page : elle suit alors le même chemin qu'un document scanné. */
async function photo(octets: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const image = await createImageBitmap(new Blob([octets])).catch(() => { throw new Error("Cette image est illisible."); });
  const e = Math.min(1, 3500 / Math.max(image.width, image.height)), toile = document.createElement("canvas");
  toile.width = Math.round(image.width * e); toile.height = Math.round(image.height * e);
  const c = toile.getContext("2d")!;
  c.fillStyle = "#fff"; c.fillRect(0, 0, toile.width, toile.height); c.drawImage(image, 0, 0, toile.width, toile.height); image.close();
  const jpeg = await new Promise<Blob | null>((r) => toile.toBlob(r, "image/jpeg", 0.92));
  if (!jpeg) throw new Error("Cette image est illisible.");
  return pdfImage(new Uint8Array(await jpeg.arrayBuffer()), toile.width, toile.height);
}

/** Beaucoup de logiciels enregistrent une page web ou du XML sous l'extension .xls. */
function fauxClasseur(texte: string): Feuille[] | null {
  const net = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
  if (/<Workbook[^>]+schemas-microsoft-com:office:spreadsheet/i.test(texte)) {
    const ss = "urn:schemas-microsoft-com:office:spreadsheet", d = new DOMParser().parseFromString(texte, "application/xml");
    return [...d.getElementsByTagNameNS(ss, "Worksheet")].map((f) => ({
      nom: f.getAttributeNS(ss, "Name") ?? "Feuille", lignes: [...f.getElementsByTagNameNS(ss, "Row")].map((r) => {
        const l: string[] = [];
        for (const c of r.getElementsByTagNameNS(ss, "Cell")) { const k = +(c.getAttributeNS(ss, "Index") ?? 0), v = c.getElementsByTagNameNS(ss, "Data")[0]; l[k ? k - 1 : l.length] = net(v?.textContent ?? "").replace(/^(\d{4}-\d\d-\d\d)T.*/, "$1").replace(/^(-?\d+)\.(\d+)$/, (_, a, b) => `${a},${b.slice(0, 2).padEnd(2, "0")}`); }
        return Array.from(l, (x) => x ?? "");
      }).filter((l) => l.some(Boolean)),
    }));
  }
  if (!/<table[\s>]/i.test(texte)) return null;
  return [...new DOMParser().parseFromString(texte, "text/html").querySelectorAll("table")].map((t, i) => ({ nom: `Tableau ${i + 1}`, lignes: [...t.rows].map((r) => [...r.cells].map((c) => net(c.textContent))).filter((l) => l.some(Boolean)) })).filter((f) => f.lignes.length > 1);
}

export async function lireDocument(f: File, avance?: Avance): Promise<Ouvert> {
  const octets = new Uint8Array(await f.arrayBuffer());
  if (!octets.length) throw new Error("Ce fichier est vide.");
  const s = strFromU8(octets.slice(0, 12), true);
  if (s.startsWith("%PDF")) return { octets, ...(await lirePdf(octets.slice(), f.name, avance)) };
  if (/^(\xff\xd8\xff|\x89PNG|BM|GIF8)|^RIFF....WEBP/s.test(s)) return { octets, ...(await lirePdf(await photo(octets), f.name, avance)) };
  const tableurs = (feuilles: Feuille[]): Ouvert => ({ octets, feuilles, texte: feuilles.flatMap((x) => x.lignes.slice(0, 400)).map((l) => l.filter(Boolean).join(" ")).join("\n") });
  if (s.startsWith("PK")) return tableurs(lireXlsx(octets));
  if (s.startsWith("ÐÏ")) return tableurs(lireXls(octets));
  let texte: string;
  try { texte = new TextDecoder("utf-8", { fatal: true }).decode(octets); } catch { texte = new TextDecoder("windows-1252").decode(octets); }
  if (texte.includes("\u0000")) throw new Error("Format non pris en charge. Utilisez un PDF, une image, un classeur Excel, un CSV, un OFX ou un QIF.");
  const faux = fauxClasseur(texte);
  if (faux) return tableurs(faux);
  return tableurs([{ nom: f.name, lignes: /<STMTTRN>/i.test(texte) ? lireOfx(texte) : /^!Type:/im.test(texte) ? lireQif(texte.replace(/^!.*$/gm, "")) : lireCsv(texte) }]);
}
