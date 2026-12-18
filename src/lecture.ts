// Transforme un tableau brut (CSV, Excel, PDF, OFX, QIF) en écritures, mouvements, budget ou copropriétaires.
import { sansAccent } from "./format.ts";
import { identifier, type Coproprietaire, type Ecriture, type LigneBalance, type LigneBudget, type Mouvement } from "./modele.ts";
import { normaliserCompte } from "./plan.ts";

export type Nature = "ecritures" | "banque" | "budget" | "coproprietaires" | "balance";
export type Role = "" | "date" | "compte" | "nomCompte" | "journal" | "piece" | "libelle" | "tiers" | "debit" | "credit" | "montant" | "solde" | "precedent" | "lots" | "batiment" | "tantiemes" | "appels";
export const ROLES: Record<Nature, [Role, string][]> = {
  ecritures: [["date", "Date"], ["compte", "Compte"], ["nomCompte", "Nom du compte"], ["journal", "Journal"], ["piece", "N° de pièce"], ["libelle", "Libellé"], ["tiers", "Fournisseur ou tiers"], ["debit", "Débit"], ["credit", "Crédit"], ["montant", "Montant unique"]],
  banque: [["date", "Date"], ["libelle", "Libellé"], ["debit", "Débit"], ["credit", "Crédit"], ["montant", "Montant signé"], ["solde", "Solde"]],
  budget: [["compte", "Compte"], ["libelle", "Libellé"], ["montant", "Budget voté"], ["precedent", "Réalisé exercice précédent"]],
  coproprietaires: [["tiers", "Copropriétaire"], ["lots", "Lots"], ["batiment", "Bâtiment"], ["tantiemes", "Tantièmes"], ["appels", "Provisions appelées"], ["solde", "Solde dû"], ["debit", "Solde débiteur"], ["credit", "Solde créditeur"]],
  balance: [["compte", "Compte"], ["libelle", "Libellé"], ["debit", "Solde débiteur"], ["credit", "Solde créditeur"], ["solde", "Solde unique"]],
};

const nettoyer = (s: string) => s.replace(/\s+/g, " ").trim();

/** Vrai si les chiffres ne forment pas un seul nombre : les milliers vont par trois, et il n'y a qu'une partie décimale. */
function colles(brut: string): boolean {
  const s = (/\d.*\d|\d/.exec(brut)?.[0] ?? "").replace(/\s*([.,'])\s*/g, "$1").replace(/\s+/g, " ");
  return !/^\d*$|^\d+[.,]\d*$|^\d{1,3}([ .,']\d{3})+([.,]\d*)?$/.test(s);
}

/** « 1 234,56 », « 1.234,56- », « (12.50) », « 12,50 D » en centimes ; null si ce n'est pas un montant. */
export function lireMontant(brut: string): number | null {
  let s = brut.replace(/[\s  €*]|EUR/gi, "").replace(/[−–]/g, "-");
  // Deux nombres dans la même case ne font pas un montant : « 150,00 1 234,56 » n'est pas 150 001 234,56.
  if (colles(brut)) return null;
  let signe = 1;
  if (/^\(.*\)$/.test(s)) { signe = -1; s = s.slice(1, -1); }
  const suffixe = /(CR|DB|C|D)$/i.exec(s);
  if (suffixe) { if (/^D/i.test(suffixe[0])) signe = -signe; s = s.slice(0, -suffixe[0].length); }
  if (/^[+-]/.test(s)) { if (s[0] === "-") signe = -signe; s = s.slice(1); }
  else if (s.endsWith("-")) { signe = -signe; s = s.slice(0, -1); }
  s = s.replace(/'/g, "");
  const v = s.lastIndexOf(","), p = s.lastIndexOf("."), dec = Math.max(v, p);
  if (dec >= 0) {
    // Un seul type de séparateur suivi d'exactement trois chiffres : ce sont des milliers.
    const milliers = s.length - dec - 1 === 3 && (v < 0 || p < 0);
    s = milliers ? s.replace(/[.,]/g, "") : `${s.slice(0, dec).replace(/[.,]/g, "")}.${s.slice(dec + 1)}`;
  }
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return null;
  // Aucun compte de copropriété n'atteint cent millions d'euros : c'est une référence, ou des nombres collés.
  if (Number(s) >= 1e8) return null;
  return signe * Math.round(Number(s) * 100) || 0;
}

const MOIS = ["janv", "fevr", "mars", "avr", "mai", "juin", "juil", "aout", "sept", "oct", "nov", "dec"];
/** Accepte 31/12/2025, 31.12.25, 2025-12-31, 20251231, 31 déc. 2025, 31/12 (année déduite de l'exercice) et les numéros de jour Excel. */
export function lireDate(brut: string, periode?: { debut: string; fin: string }): string | null {
  const s = sansAccent(brut.trim());
  const iso = (a: number, m: number, j: number) => {
    const d = new Date(Date.UTC(a, m - 1, j));
    return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j ? d.toISOString().slice(0, 10) : null;
  };
  const an = (x: string) => (x.length === 2 ? 2000 + Number(x) : Number(x));
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t ].*)?$/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?: \d{1,2}:.*)?$/.exec(s);
  if (m) return iso(an(m[3]), +m[2], +m[1]);
  m = /^(\d{1,2})[-/. ]?([a-z]{3,9})\.?[-/. ]?(\d{4}|\d{2})$/.exec(s);
  if (m) {
    const i = MOIS.findIndex((x) => m![2].startsWith(x) || x.startsWith(m![2]));
    return i < 0 ? null : iso(an(m[3]), i + 1, +m[1]);
  }
  m = /^(20\d\d)(\d\d)(\d\d)$/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  if (/^\d{5}$/.test(s) && +s > 36000 && +s < 60000) return new Date((+s - 25569) * 864e5).toISOString().slice(0, 10);
  m = /^(\d{1,2})[-/. ](\d{1,2})$/.exec(s);
  if (m && periode) for (const a of new Set([+periode.debut.slice(0, 4), +periode.fin.slice(0, 4)])) {
    const d = iso(a, +m[2], +m[1]);
    if (d && d >= periode.debut && d <= periode.fin) return d;
  }
  return null;
}

/** CSV : devine le séparateur et respecte les guillemets. */
export function lireCsv(texte: string): string[][] {
  const t = texte.replace(/^﻿/, "");
  const tete = t.split(/\r?\n/).slice(0, 30);
  const note = (c: string) => tete.filter((l) => l.split(c).length > 2).length * 1000 + tete.join("").split(c).length;
  const sep = [";", "\t", ",", "|"].sort((a, b) => note(b) - note(a))[0];
  const lignes: string[][] = [];
  let ligne: string[] = [], champ = "", cite = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (cite) {
      if (c !== '"') champ += c;
      else if (t[i + 1] === '"') { champ += c; i++; } else cite = false;
    } else if (c === '"' && !champ.trim()) { cite = true; champ = ""; }
    else if (c === sep) { ligne.push(champ); champ = ""; }
    else if (c === "\n") { lignes.push([...ligne, champ]); ligne = []; champ = ""; }
    else champ += c;
  }
  if (champ || ligne.length) lignes.push([...ligne, champ]);
  return lignes.map((l) => l.map(nettoyer)).filter((l) => l.some(Boolean));
}

const balise = (bloc: string, nom: string) => nettoyer((new RegExp(`<${nom}>([^<\r\n]*)`, "i").exec(bloc)?.[1] ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
export function lireOfx(t: string): string[][] {
  const blocs = t.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0]);
  return [["Date", "Libellé", "Montant"], ...blocs.map((b) => [balise(b, "DTPOSTED").slice(0, 8), nettoyer(`${balise(b, "NAME")} ${balise(b, "MEMO")} ${balise(b, "CHECKNUM")}`), balise(b, "TRNAMT")])];
}
export function lireQif(t: string): string[][] {
  return [["Date", "Libellé", "Montant"], ...t.split(/^\^/m).map((b) => {
    const v = (c: string) => nettoyer(new RegExp(`^${c}(.*)$`, "m").exec(b)?.[1] ?? "");
    return [v("D").replace(/'/g, "/"), nettoyer(`${v("P")} ${v("M")} ${v("N")}`), v("T")];
  }).filter((l) => l[0] && l[2])];
}

/** Mots qui trahissent le rôle d'une colonne, du plus précis au plus vague. */
const INDICES: [Role, RegExp][] = [
  ["solde", /solde|balance/], ["nomCompte", /(libelle|nom|intitule|designation).*(compte|poste)|compte.*(libelle|nom|intitule)/],
  ["precedent", /realise|precedent|n ?- ?1|approuve/], ["debit", /debit|depense|sortie/], ["credit", /credit|recette|entree|produit/],
  ["tantiemes", /tantieme|millieme|quote/], ["appels", /appel|provision/], ["lots", /\blots?\b/], ["batiment", /batiment|\bbat\b|escalier/],
  ["date", /^date|^jour|comptabilis/], ["journal", /journal|^jnl|^code j/], ["piece", /piece|n.? ?fact|reference|^ref|justificatif/],
  ["tiers", /fournisseur|tiers|coproprietaire|beneficiaire|proprietaire|^nom/], ["compte", /compte|^cpte|^cpt|poste|^n°/],
  ["montant", /montant|budget|vote|somme|ttc|valeur/], ["libelle", /libelle|operation|designation|intitule|description|nature|detail|objet/],
];
export interface Analyse { entete: number; roles: Role[] }

export function devinerRoles(t: string[][], nature: Nature): Analyse {
  const permis = new Set(ROLES[nature].map(([r]) => r));
  if (nature === "coproprietaires" || nature === "balance") {
    // Situation des copropriétaires : les dernières colonnes Débiteur et Créditeur portent le solde de fin d'exercice.
    const i = t.slice(0, 40).findIndex((l) => l.some((c) => (nature === "balance" ? /debit/ : /debiteur/).test(sansAccent(c))) && l.some((c) => (nature === "balance" ? /credit/ : /crediteur/).test(sansAccent(c))));
    if (i >= 0) {
      const roles: Role[] = Array.from({ length: Math.max(...t.map((l) => l.length)) }, () => "");
      roles[t[i].findLastIndex((c) => /debit/.test(sansAccent(c)))] = "debit";
      roles[t[i].findLastIndex((c) => /credit/.test(sansAccent(c)))] = "credit";
      const lettres = roles.map((r, k) => (r ? -1 : t.slice(i + 1).reduce((s, l) => s + (/[a-z]{3}/i.test(l[k] ?? "") ? 1 : 0), 0)));
      roles[lettres.indexOf(Math.max(...lettres))] = nature === "balance" ? "libelle" : "tiers";
      const compte = roles.findIndex((r, k) => !r && t.slice(i + 1).filter((l) => /^[1-7]\d{1,8}(-\d+)?[A-Z]{0,10}$/i.test(l[k] ?? "")).length > (t.length - i) / 3);
      if (nature === "balance" && compte >= 0) roles[compte] = "compte";
      const bat = nature === "balance" ? -1 : t[i].findIndex((c, k) => !roles[k] && /batiment|^bat\b/.test(sansAccent(c)));
      if (bat >= 0) roles[bat] = "batiment";
      return { entete: i, roles };
    }
  }
  let mieux: Analyse = { entete: -1, roles: [] }, score = 1;
  t.slice(0, 40).forEach((l, i) => {
    // Un en-tête ne contient ni montant ni date.
    if (l.some((c) => lireDate(c) || (/\d[.,]\d\d\b/.test(c) && lireMontant(c) !== null))) return;
    const pris = new Set<Role>();
    const roles = l.map((c): Role => {
      const s = sansAccent(c);
      if (!s || s.length > 45 || (nature === "banque" && /date.*valeur|^valeur/.test(s))) return "";
      for (const [r, motif] of INDICES) if (permis.has(r) && !pris.has(r) && motif.test(s)) { pris.add(r); return r; }
      return "";
    });
    if (pris.size > score) { score = pris.size; mieux = { entete: i, roles }; }
  });
  const largeur = Math.max(0, ...t.slice(0, 200).map((l) => l.length));
  const roles: Role[] = Array.from({ length: largeur }, (_, i) => mieux.roles[i] ?? "");
  // Sans en-tête parlant, on regarde le contenu des colonnes.
  const corps = t.slice(mieux.entete + 1, mieux.entete + 201);
  const part = (i: number, f: (c: string) => boolean) => {
    const v = corps.map((l) => l[i] ?? "").filter(Boolean);
    return v.length < 2 ? 0 : v.filter(f).length / v.length;
  };
  const placer = (r: Role, f: (c: string) => boolean) => {
    if (!permis.has(r) || roles.includes(r)) return;
    const i = roles.findIndex((x, k) => !x && mieux.entete < 0 && part(k, f) > 0.6);
    if (i >= 0) roles[i] = r;
  };
  placer("date", (c) => !/^\d+$/.test(c) && lireDate(c, { debut: "2024-01-01", fin: "2024-12-31" }) !== null);
  if (nature === "ecritures" || nature === "budget") placer("compte", (c) => /^[1-7]\d{1,7}(-\d+)?$/.test(c));
  if (!roles.some((r) => r === "debit" || r === "credit" || r === "montant")) placer("montant", (c) => /[.,]\d\d\D*$/.test(c) && lireMontant(c) !== null);
  const texte: Role = nature === "coproprietaires" ? "tiers" : "libelle";
  if (!roles.includes(texte)) {
    let choix = -1, long = 0;
    roles.forEach((r, k) => {
      const n = r ? 0 : corps.reduce((s, l) => s + (/[a-z]{3}/i.test(l[k] ?? "") ? l[k].length : 0), 0);
      if (n > long) { long = n; choix = k; }
    });
    if (choix >= 0) roles[choix] = texte;
  }
  return { entete: mieux.entete, roles };
}

export function devinerNature(t: string[][], nom: string): Nature {
  const s = sansAccent(`${nom} ${t.slice(0, 40).flat().join(" ")}`);
  const n = (r: RegExp) => (s.match(r) ?? []).length;
  const points: [Nature, number][] = [
    ["banque", n(/releve de compte|releve bancaire|\biban\b|\bbic\b|date.{0,3}valeur|ancien solde|nouveau solde|banque|\bvir\b|virement|prlv|cheque/g)],
    ["budget", n(/budget|previsionnel|exercice a voter|annexe/g) * 2],
    ["coproprietaires", n(/tantieme|millieme|coproprietaires?\b|\blots?\b/g)],
    ["balance", n(/balance (generale|des comptes|comptable)/g) * 6],
    ["ecritures", n(/grand.livre|journal|ecriture|\bpiece|fournisseur|facture|\bcompte;|releve (general )?des depenses/g) + 0.5],
  ];
  return points.sort((a, b) => b[1] - a[1])[0][0];
}

export type LigneLue = Ecriture | Mouvement | LigneBudget | Coproprietaire | LigneBalance;
export interface Resultat {
  lignes: LigneLue[];
  ignorees: { numero: number; texte: string; raison: string }[];
  /** Soldes de début et de fin imprimés sur un relevé bancaire. */
  ouverture: number | null; cloture: number | null;
  /** Dates écrites à côté de ces soldes, si elles y sont. */
  ouvertureLe: string | null; clotureLe: string | null;
  /** Montants des lignes écartées : les totaux imprimés s'y trouvent. */
  totaux: number[];
}
const TOTAL = /^(sous[- ]?)?total\b(?! ?(energ|direct))|^totaux|^a?\s?report(er)?\b|^solde (au|a la|initial|precedent|final|crediteur|debiteur|en euros|anterieur)|^ancien solde|^nouveau solde|^cumul|^part (locative|proprietaire)|a repartir ?en \d/;

export function convertir(t: string[][], a: Analyse, nature: Nature, periode: { debut: string; fin: string }, compteId = "courant"): Resultat {
  const ignorees: Resultat["ignorees"] = [], totaux: number[] = [], brutes: Omit<LigneLue, "id">[] = [];
  let ouverture: number | null = null, cloture: number | null = null, ouvertureLe: string | null = null, clotureLe: string | null = null;
  let compte = "", nomCompte = "", derniere = "";

  t.forEach((l, i) => {
    if (i <= a.entete) return;
    const col = (r: Role) => nettoyer(a.roles.map((x, k) => (x === r ? l[k] ?? "" : "")).filter(Boolean).join(" "));
    const val = (r: Role) => lireMontant(col(r));
    const tout = nettoyer(l.join(" "));
    const ignorer = (raison: string) => { totaux.push(...l.flatMap((c) => (/\d[.,]\d\d\D{0,3}$/.test(c) ? lireMontant(c) ?? [] : []))); if (tout) ignorees.push({ numero: i + 1, texte: tout.slice(0, 160), raison }); };
    /** Ligne de texte seule, sous une opération : c'est la suite du libellé. */
    const suite = () => {
      const avant = brutes.at(-1) as { libelle: string } | undefined;
      if (!avant || col("libelle") !== tout || tout.length > 90 || avant.libelle.length > 200 || !/[a-z]/i.test(tout) || /^\d{2,8}\s+[A-Z]/.test(tout)) return false;
      avant.libelle = nettoyer(`${avant.libelle} ${tout}`);
      return true;
    };
    // Sur un scan, un reste de marge peut précéder la date : « ré 14/04/2026 ».
    const d = lireDate(col("date"), periode) ?? lireDate(/^\D{1,4} (\d\d\/\d\d\/\d{4})$/.exec(col("date"))?.[1] ?? "", periode);
    const etiquette = [tout, col("libelle")].map(sansAccent).find((s) => TOTAL.test(s));
    if (etiquette && (!d || /solde|report/.test(etiquette))) {
      if (nature === "banque" && etiquette.includes("solde")) {
        const cre = val("credit"), deb = val("debit");
        const s = val("solde") ?? (cre ? Math.abs(cre) : deb ? -Math.abs(deb) : val("montant"));
        const le = d ?? lireDate(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.exec(tout)?.[0] ?? "");
        if (s !== null) { if (ouverture === null && !brutes.length) { ouverture = s; ouvertureLe = le; } else { cloture = s; clotureLe = le; } }
      }
      return ignorer("Ligne de total, de solde ou de report");
    }

    if (nature === "ecritures") {
      let debit = val("debit") ?? 0, credit = val("credit") ?? 0;
      if (!debit && !credit) { const m = val("montant") ?? 0; debit = Math.max(m, 0); credit = Math.max(-m, 0); }
      if (debit < 0 || credit < 0) [debit, credit] = [Math.max(debit, 0) + Math.max(-credit, 0), Math.max(credit, 0) + Math.max(-debit, 0)];
      const n = normaliserCompte(col("compte"));
      const ajouter = (jour: string) => brutes.push({
        date: jour, compte: n || compte, nomCompte: col("nomCompte") || (n ? "" : nomCompte), journal: col("journal"),
        piece: col("piece"), libelle: col("libelle"), tiers: col("tiers"), debit, credit,
      } satisfies Omit<Ecriture, "id">);
      if (d) {
        if (!debit && !credit) return ignorer("Montant absent ou nul");
        if (!n && !compte) return ignorer("Compte absent");
        derniere = d;
        ajouter(d);
        return;
      }
      if (debit || credit) {
        // Relevé de dépenses où la date n'est pas répétée : on reprend celle de la ligne précédente.
        if (derniere && !col("date") && (n || compte)) { ajouter(derniere); return; }
        return ignorer("Date absente ou illisible");
      }
      // Titre de section d'un grand livre : « 611 Nettoyage des locaux ».
      const s = /^(?:compte\s*(?:n°)?\s*:?\s*)?([1-7]\d{1,8}(?:-\d+)?[A-Z]{0,10})\s*[-:]?\s+(.*[a-z].*)$/i.exec(tout);
      if (s) { compte = normaliserCompte(s[1]); nomCompte = nettoyer(s[2]); return; }
      if (!suite()) ignorer("Ni date ni montant");
    } else if (nature === "banque") {
      const deb = val("debit"), cre = val("credit");
      const montant = deb || cre ? Math.abs(cre ?? 0) - Math.abs(deb ?? 0) : val("montant") ?? 0;
      if (!d) { if (montant || !suite()) ignorer(montant ? "Date absente ou illisible" : "Ni date ni montant"); return; }
      if (!montant) return ignorer("Montant absent ou nul");
      brutes.push({ compteId, date: d, libelle: col("libelle"), montant, solde: val("solde") } satisfies Omit<Mouvement, "id">);
    } else if (nature === "budget") {
      let n = normaliserCompte(col("compte")), libelle = col("libelle");
      const s = /^([1-7]\d{1,8})\s+(.*)$/.exec(n ? "" : libelle);
      if (s) { n = s[1]; libelle = s[2]; }
      const m = val("montant"), p = val("precedent");
      if (!/^[67]\d/.test(n)) return ignorer("Pas de compte de charge ou de produit");
      if (m === null && p === null) return ignorer("Montant absent");
      brutes.push({ compte: n, libelle, montant: m ?? 0, precedent: p } satisfies Omit<LigneBudget, "id">);
    } else if (nature === "balance") {
      let n = normaliserCompte(col("compte")), libelle = col("libelle");
      const s = /^([1-7]\d{1,8})\s+(.*)$/.exec(n ? "" : libelle), deb = val("debit"), cre = val("credit");
      if (s) { n = s[1]; libelle = s[2]; }
      const solde = deb !== null || cre !== null ? (deb ?? 0) - (cre ?? 0) : val("solde");
      if (!/^[1-7]\d/.test(n)) return ignorer("Compte absent");
      if (solde === null) return ignorer("Solde absent");
      brutes.push({ compte: n, libelle, solde } satisfies Omit<LigneBalance, "id">);
    } else {
      // Le numéro de compte du copropriétaire, « 0012 DUPONT », n'est pas dans son nom.
      const nom = col("tiers").replace(/^\d{3,8}\s+(?=\D)/, ""), q = val("tantiemes"), deb = val("debit"), cre = val("credit");
      const solde = val("solde") ?? (deb !== null || cre !== null ? Math.abs(deb ?? 0) - Math.abs(cre ?? 0) : null);
      if (!/[a-z]{2}/i.test(nom) || (q === null && solde === null)) return ignorer("Nom absent, ou ni tantièmes ni solde");
      brutes.push({ nom, lots: col("lots"), tantiemes: (q ?? 0) / 100, appels: val("appels"), solde, ...(col("batiment") ? { batiment: col("batiment") } : {}) } satisfies Omit<Coproprietaire, "id">);
    }
  });
  const prefixe = { ecritures: "e", banque: `b-${compteId}-`, budget: "p", coproprietaires: "c", balance: "l" }[nature];
  return { lignes: identifier<LigneLue>(brutes, prefixe), ignorees, ouverture, cloture, ouvertureLe, clotureLe, totaux };
}
