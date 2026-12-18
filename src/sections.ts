// Un PDF de syndic mêle souvent lettres, contrats et tableaux. On y repère les tableaux de comptes d'après leurs titres.
import { sansAccent } from "./format.ts";
import { lireDate, type Analyse, type Nature, type Role } from "./lecture.ts";
import { enTableau, MONTANT, type Bout } from "./tableau.ts";

export interface Periode { debut: string; fin: string }
export interface Section { titre: string; nature: Nature | null; pages: number[]; /** Annexe comptable officielle : ordre des colonnes fixé par le décret. */ annexe?: 2 | 3 }

/** Titres comparés sans accents ni espaces : « A N N E X E  3 » compris. L'ordre compte. */
const TITRES: [RegExp, Nature | null, string, (2 | 3)?][] = [
  [/situationdeshonoraires/, null, "Honoraires"], [/etatfinancier/, null, "Annexe 1"],
  [/comptedegestiongeneral/, "budget", "Annexe 2, compte de gestion général", 2],
  [/comptedegestionpouroperationscourantes/, "budget", "Annexe 3, budget et charges courantes", 3],
  [/comptedegestionpourtravaux/, null, "Annexe 4"], [/etatdestravaux/, null, "Annexe 5"],
  [/balance(generale|descomptes|comptable)/, "balance", "Balance générale"], [/journal(des|de|d)?(achats|banque|tresorerie)/, "ecritures", "Journal"],
  [/grandlivre/, "ecritures", "Grand livre"],
  [/(etat|releve|detail|liste)(general|generale)?(des|de)(depenses|charges)/, "ecritures", "État des dépenses"],
  [/(situation|liste|balance|soldes?|etat)(des|de)(soldes(des|de))?coproprietaires/, "coproprietaires", "Situation des copropriétaires"],
  [/relevede(votre)?compte|relevebancaire|extraitdecompte/, "banque", "Relevé de banque"],
  [/budgetprevisionnel/, "budget", "Budget prévisionnel"],
];

/** Tableaux de comptes trouvés dans le document ; vide si aucun titre n'est reconnu. */
export function reperer(pages: Bout[][]): Section[] {
  const sections: Section[] = [];
  let cours: Section | null = null;
  pages.forEach((p, i) => {
    const t = enTableau([p]), n = t.filter((l) => l.some((c) => MONTANT.test(c))).length;
    let titre: (typeof TITRES)[number] | undefined;
    for (const l of t.slice(0, 20)) {
      const s = sansAccent(l.join("")).replace(/[^a-z0-9]/g, "");
      if (s.length < 130) titre = TITRES.find(([r]) => r.test(s));
      if (titre) break;
    }
    if (cours && n > 0 && titre?.[2] === cours.titre) cours.pages.push(i);
    else if (titre && n >= 3) sections.push(cours = { titre: titre[2], nature: titre[1], annexe: titre[3], pages: [i] });
    // Suite d'un tableau dont le titre n'est pas répété.
    else if (cours && !titre && n >= 3) cours.pages.push(i);
    else cours = null;
  });
  const utiles = sections.filter((s) => s.nature);
  // L'annexe 3 détaille les mêmes charges que l'annexe 2 : importer les deux compterait le budget deux fois.
  return utiles.some((s) => s.annexe === 3) ? utiles.filter((s) => s.annexe !== 2) : utiles;
}

/** Groupes de pages qui se suivent et portent des montants, quand aucun titre n'est reconnu. */
export function pagesChiffrees(pages: Bout[][]): number[][] {
  const r: number[][] = [];
  pages.forEach((p, i) => {
    if (enTableau([p]).filter((l) => l.some((c) => MONTANT.test(c))).length < 5) return;
    if (r.at(-1)?.at(-1) === i - 1) r.at(-1)!.push(i); else r.push([i]);
  });
  return r;
}

/** Premier « du 01/07/2025 au 30/06/2026 » d'environ un an. */
export function lirePeriode(t: string[][]): Periode | undefined {
  for (const l of t) {
    // « Budget prévisionnel de l'exercice (N+2) du… » n'est pas la période des comptes.
    if (/n\s*\+\s*[12z]/i.test(l.join(" "))) continue;
    const m = /du(\d\d\/\d\d\/\d{4})au(\d\d\/\d\d\/\d{4})/i.exec(l.join("").replace(/\s/g, ""));
    const debut = m && lireDate(m[1]), fin = m && lireDate(m[2]);
    if (debut && fin) { const j = (Date.parse(fin) - Date.parse(debut)) / 864e5; if (j > 300 && j < 560) return { debut, fin }; }
  }
}

/** Colonnes des annexes 2 et 3 : N-1 approuvé, N voté, N réalisé, N+1 voté, N+2 à voter. On prend celles de l'exercice ouvert. */
export function rolesAnnexe(t: string[][], clos: Periode | undefined, ex: Periode): Analyse | null {
  const lignes = t.filter((l) => l.some((c) => /^[67]\d{2,7}( |$)/.test(c))), largeur = Math.max(0, ...t.map((l) => l.length));
  const part = (k: number, r: RegExp) => lignes.filter((l) => r.test(l[k] ?? "")).length / lignes.length;
  if (lignes.length < 3) return null;
  const rang = Array.from({ length: largeur }, (_, k) => k), chiffres = rang.filter((k) => part(k, /^-?[\d .]*[.,]?\d\d$/) > 0.6 && part(k, MONTANT) > 0.5).slice(0, 5);
  if (chiffres.length < 5) return null;
  const roles: Role[] = rang.map(() => "");
  const compte = rang.find((k) => k < chiffres[0] && part(k, /^[67]\d{2,7}$/) > 0.6);
  if (compte !== undefined) roles[compte] = "compte";
  const texte = rang.filter((k) => k < chiffres[0] && k !== compte).sort((a, b) => part(b, /[a-z]{3}/i) - part(a, /[a-z]{3}/i))[0];
  if (texte !== undefined) roles[texte] = "libelle";
  const ecart = clos ? +ex.debut.slice(0, 4) - +clos.debut.slice(0, 4) : 0;
  const [vote, avant] = ecart === 1 ? [3, 2] : ecart === 2 ? [4, -1] : [1, 0];
  roles[chiffres[vote]] = "montant";
  // Colonne entière à zéro : l'exercice précédent n'a pas été repris, ce n'est pas une dépense nulle.
  if (avant >= 0 && lignes.some((l) => /[1-9]/.test(l[chiffres[avant]] ?? ""))) roles[chiffres[avant]] = "precedent";
  return { entete: t.indexOf(lignes[0]) - 1, roles };
}
