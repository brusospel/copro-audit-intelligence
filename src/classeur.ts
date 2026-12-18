// Écrit un classeur Excel (.xlsx) à plusieurs feuilles, sans dépendance à Excel.
import { strToU8, zipSync } from "fflate";

export type Genre = "texte" | "euros" | "nombre" | "pourcent" | "date";
/** Les montants sont en centimes, les pourcentages en fraction, les dates en AAAA-MM-JJ. */
export interface FeuilleXlsx { nom: string; colonnes: [titre: string, genre: Genre, largeur: number][]; lignes: (string | number | null | undefined)[][] }

// Les caractères de contrôle rendraient le fichier illisible.
const h = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const lettre = (n: number): string => (n < 26 ? "" : lettre(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
const STYLE: Record<Genre, number> = { texte: 2, euros: 3, nombre: 0, pourcent: 4, date: 5 };
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', NS = "http://schemas.openxmlformats.org";

function cellule(v: string | number | null | undefined, genre: Genre, ref: string): string {
  if (v === null || v === undefined || v === "") return "";
  // Le texte est écrit en clair, jamais en formule : « =1+1 » reste un texte.
  if (genre === "texte" || (typeof v === "string" && !(genre === "date" && /^\d{4}-\d\d-\d\d$/.test(v)))) return `<c r="${ref}" s="2" t="inlineStr"><is><t xml:space="preserve">${h(String(v).slice(0, 32000))}</t></is></c>`;
  const n = genre === "date" ? Date.parse(String(v)) / 864e5 + 25569 : genre === "euros" ? (v as number) / 100 : v;
  return `<c r="${ref}" s="${STYLE[genre]}"><v>${n}</v></c>`;
}
function feuille(f: FeuilleXlsx): string {
  const fin = lettre(f.colonnes.length - 1);
  return `${XML}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${f.colonnes.map(([, , l], i) => `<col min="${i + 1}" max="${i + 1}" width="${l}" customWidth="1"/>`).join("")}</cols><sheetData>
<row r="1" ht="22" customHeight="1">${f.colonnes.map(([t], i) => `<c r="${lettre(i)}1" s="1" t="inlineStr"><is><t>${h(t)}</t></is></c>`).join("")}</row>
${f.lignes.map((l, i) => `<row r="${i + 2}">${f.colonnes.map(([, g], k) => cellule(l[k], g, `${lettre(k)}${i + 2}`)).join("")}</row>`).join("")}</sheetData>${f.lignes.length ? `<autoFilter ref="A1:${fin}${f.lignes.length + 1}"/>` : ""}</worksheet>`;
}
export function ecrireXlsx(feuilles: FeuilleXlsx[]): Uint8Array {
  const noms = new Set<string>(), nommer = (n: string) => { const b = n.replace(/[\\/?*[\]:]/g, " ").slice(0, 28); let x = b; for (let i = 2; noms.has(x.toLowerCase()); i++) x = `${b} ${i}`; noms.add(x.toLowerCase()); return x; };
  const police = (x: string) => `<font>${x}<sz val="11"/><name val="Segoe UI"/></font>`;
  const fichiers: Record<string, string> = {
    "[Content_Types].xml": `${XML}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${feuilles.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${feuilles.map((f, i) => `<sheet name="${h(nommer(f.nom))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="${NS}/package/2006/relationships">${feuilles.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${feuilles.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${XML}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2">${police("")}${police('<b/><color rgb="FFFFFFFF"/>')}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF16244A"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"><alignment vertical="center"/></xf><xf xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" numFmtId="9" applyNumberFormat="1"/><xf xfId="0" numFmtId="165" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  };
  feuilles.forEach((f, i) => { fichiers[`xl/worksheets/sheet${i + 1}.xml`] = feuille(f); });
  return zipSync(Object.fromEntries(Object.entries(fichiers).map(([k, v]) => [k, strToU8(v)])));
}
