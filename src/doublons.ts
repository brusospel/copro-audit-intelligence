// Recherche des factures en double et des écritures qui manquent dans une série.
import { jours, plusJours, sansAccent } from "./format.ts";
import type { Ecriture } from "./modele.ts";
import { cleTiers, interverti, ressemblance, type Facture } from "./rapprochement.ts";

const nu = (s: string) => sansAccent(s).replace(/[^a-z0-9]/g, "");
const chiffres = (s: string) => s.replace(/\D/g, "");
const libelle = (f: Facture) => sansAccent(f.ecritures[0].libelle).replace(/\s+/g, " ").trim();
const mediane = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1];

/** Même fournisseur, même écrit autrement : « Durand », « Sté Durand Plomberie ». */
export const memeTiers = (a: Facture, b: Facture) => (cleTiers(a.tiers) !== "" && cleTiers(a.tiers) === cleTiers(b.tiers)) || ressemblance(a.tiers, b.tiers) >= 0.5;
/** Même numéro de facture : « FA-2025/118 » vaut « FA2025118 » et, chez un même fournisseur, « 2025118 ». */
export function memePiece(a: Facture, b: Facture): boolean {
  if (!a.piece || !b.piece) return false;
  if (a.piece === b.piece || nu(a.piece) === nu(b.piece)) return true;
  const x = chiffres(a.piece);
  return x.length >= 4 && !/^20\d\d$/.test(x) && x === chiffres(b.piece) && memeTiers(a, b);
}

/** La facture d'un autre exercice que f répète. Le libellé seul ne suffit que s'il porte une année : « Maintenance T1 » revient chaque année. */
export const dejaComptee = (autres: Facture[], f: Facture) => autres.find((x) => x.montant === f.montant && memeTiers(x, f) && (memePiece(x, f) || (/20\d\d/.test(f.ecritures[0].libelle) && libelle(x) === libelle(f))));

export interface Double { f: Facture; p: Facture; raison: "piece" | "objet" | "proche"; delai: number }
/** Chaque facture déjà comptée plus tôt, avec celle qu'elle répète. Un avoir du même montant annule un double. */
export function doublons(factures: Facture[]): Double[] {
  const parMontant = new Map<number, Facture[]>(), r: Double[] = [], pris = new Set<Facture>();
  for (const f of factures) { const k = Math.abs(f.montant); const l = parMontant.get(k); if (l) l.push(f); else parMontant.set(k, [f]); }
  for (const g of parMontant.values()) {
    const l = g.filter((f) => f.montant < 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), avoirs = g.filter((f) => f.montant > 0);
    l.forEach((f, i) => {
      let mieux: Double | null = null;
      for (let j = i - 1; j >= 0; j--) {
        const p = l[j], raison = comparer(p, f, l);
        if (raison && (!mieux || (raison === "piece" && mieux.raison !== "piece"))) mieux = { f, p, raison, delai: jours(p.date, f.date) };
      }
      if (!mieux) return;
      const avoir = avoirs.find((a) => !pris.has(a) && a.date >= mieux.p.date && (memeTiers(a, f) || memePiece(a, f)));
      if (avoir) pris.add(avoir); else r.push(mieux);
    });
  }
  return r;
}
/** Période ou étape écrite dans le libellé : « juillet », « 07/2025 », « 3EME TRIMESTRE », « acompte ». */
const epoque = (f: Facture) => {
  const s = libelle(f), mois = "janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre";
  return [...(s.match(new RegExp(`\\b(${mois})\\b|\\b(0?[1-9]|1[0-2])/(20)?\\d\\d\\b|\\b(\\d|i)(er|e|eme) ?trim\\w*|\\bt[1-4]\\b`, "g")) ?? [])].sort().join(" ");
};
const etape = (f: Facture) => (/\bsolde\b/.test(libelle(f)) ? "solde" : /\bac(om)?pte\b/.test(libelle(f)) ? "acompte" : "");
function comparer(p: Facture, f: Facture, l: Facture[]): Double["raison"] | null {
  const d = jours(p.date, f.date), tiers = memeTiers(p, f);
  if (memePiece(p, f) && (tiers || !cleTiers(p.tiers) || !cleTiers(f.tiers) || nu(f.piece).length >= 5)) return "piece";
  if (!tiers && (cleTiers(p.tiers) || cleTiers(f.tiers))) return null;
  if (libelle(p) === libelle(f)) {
    // Un contrat dont le libellé ne change jamais revient à intervalle régulier : ce n'est pas un double.
    const serie = l.filter((x) => memeTiers(x, f) && libelle(x) === libelle(f)), pas = serie.length > 2 ? mediane(serie.slice(1).map((x, i) => jours(serie[i].date, x.date))) : 0;
    if (!(pas > 20 && d >= pas * 0.6)) return d <= 45 || /\d/.test(libelle(f)) || serie.length === 2 ? "objet" : null;
  }
  // Honoraires de juillet et d'août saisis le même jour, acompte puis solde : deux factures différentes.
  if ((epoque(p) && epoque(f) && epoque(p) !== epoque(f)) || (etape(p) && etape(f) && etape(p) !== etape(f))) return null;
  return d <= 3 && cleTiers(f.tiers) && !(f.piece && p.piece) ? "proche" : null;
}

/** Facture inscrite le même jour sur deux comptes de charges, avec deux dettes identiques envers le fournisseur. */
export function surDeuxComptes(factures: Facture[], ecritures: Ecriture[]): Facture[] {
  const dettes = new Map<string, number>();
  for (const e of ecritures) if (e.piece && e.compte.startsWith("401") && e.credit) { const k = `${e.piece}|${e.date}|${e.credit}`; dettes.set(k, (dettes.get(k) ?? 0) + 1); }
  return factures.filter((f) => f.ecritures.length === 2 && f.ecritures[0].debit > 0 && f.ecritures[0].debit === f.ecritures[1].debit && f.ecritures[0].compte !== f.ecritures[1].compte && (dettes.get(`${f.piece}|${f.date}|${f.ecritures[0].debit}`) ?? 0) > 1);
}

/** Même numéro chez un même fournisseur, mais montants différents. Un numéro porté par plus de trois factures est une référence de contrat. */
export function piecesDivergentes(factures: Facture[]): [Facture, Facture][] {
  const r: [Facture, Facture][] = [], groupes = new Map<string, Facture[]>();
  for (const f of factures) {
    const k = chiffres(f.piece);
    if (f.montant < 0 && k.length >= 3 && !/^20\d\d$/.test(f.piece) && !/acompte|solde|situation|echeance/.test(libelle(f))) groupes.set(k, [...(groupes.get(k) ?? []), f]);
  }
  for (const g of groupes.values()) {
    const l = g.sort((a, b) => (a.date < b.date ? -1 : 1));
    l.forEach((f, i) => { const memes = l.filter((x) => memeTiers(x, f)), p = l.slice(0, i).find((x) => x.montant !== f.montant && memeTiers(x, f) && memePiece(x, f)); if (p && memes.length <= 3) r.push([p, f]); });
  }
  return r;
}

/** Périodes sans facture chez un fournisseur régulier (mois, deux mois, trimestre). precedentes : dates de ses factures de l'exercice précédent. */
export function trous(dates: string[], debut: string, fin: string, precedentes: string[]): { periode: number; manquants: string[] } | null {
  const l = [...new Set(dates)].sort(), ecarts = l.slice(1).map((d, i) => jours(l[i], d));
  if (l.length < 3) return null;
  const tombe = (e: number, p: number) => Math.round(e / p) > 0 && Math.abs(e / p - Math.round(e / p)) <= 0.25;
  const periode = [91.3, 60.9, 30.4].find((p) => ecarts.filter((e) => tombe(e, p)).length >= ecarts.length * 0.75);
  if (!periode) return null;
  const manquants: string[] = [], dernier = [...precedentes].sort().at(-1), connu = Boolean(dernier);
  l.slice(1).forEach((d, i) => { for (let n = 1; n < Math.round(jours(l[i], d) / periode); n++) manquants.push(plusJours(l[i], Math.round(n * periode))); });
  // Au début et à la fin, un long silence est plutôt un contrat commencé ou terminé en cours d'année.
  // La dernière facture de l'exercice précédent, quand elle est récente, dit exactement où reprendre le compte.
  const suit = dernier && jours(dernier, debut) <= periode * 1.25 ? Math.round(jours(dernier, l[0]) / periode) - 1 : null;
  const avant = jours(debut, l[0]) / periode, apres = jours(l.at(-1)!, fin) / periode;
  const debutAbsent = suit ?? (avant > 1.2 && (connu || avant < 2.2) ? Math.max(1, Math.floor(avant - 0.2)) : 0);
  for (let n = debutAbsent; n > 0; n--) manquants.unshift(plusJours(l[0], -Math.round(n * periode)));
  if (apres > 1.2 && (connu || apres < 2.2)) for (let n = 1; n <= Math.max(1, Math.floor(apres - 0.2)); n++) manquants.push(plusJours(l.at(-1)!, Math.round(n * periode)));
  return { periode: Math.round(periode / 30.4), manquants };
}

/** Numéros absents d'une numérotation interne suivie, commune à plusieurs fournisseurs. */
export function numerosAbsents(factures: Facture[]): { prefixe: string; absents: string[] }[] {
  const suites = new Map<string, { n: Set<number>; tiers: Set<string>; largeur: number }>();
  for (const f of factures) {
    const m = /^(.*?)(\d+)\D*$/.exec(f.piece);
    if (!m || m[2].length > 9) continue;
    const s = suites.get(m[1]) ?? { n: new Set<number>(), tiers: new Set<string>(), largeur: m[2].length };
    s.n.add(+m[2]); s.tiers.add(cleTiers(f.tiers)); suites.set(m[1], s);
  }
  return [...suites].flatMap(([prefixe, s]) => {
    const l = [...s.n].sort((a, b) => a - b), etendue = l.at(-1)! - l[0] + 1;
    if (l.length < 12 || s.tiers.size < 3 || l.length === etendue || l.length < etendue * 0.85) return [];
    const absents: string[] = [];
    for (let i = l[0]; i < l.at(-1)!; i++) if (!s.n.has(i)) absents.push(prefixe + String(i).padStart(s.largeur, "0"));
    return [{ prefixe, absents }];
  });
}

export interface Appels { nom: string; manquants: string[]; doubles: Ecriture[]; montant: number }
/** Appels de fonds oubliés ou passés deux fois, copropriétaire par copropriétaire. null : le détail par copropriétaire manque. */
export function appelsParCoproprietaire(ecritures: Ecriture[]): Appels[] | null {
  const operation = (e: Ecriture) => `${e.piece}|${e.date}`, appels = new Set(ecritures.filter((e) => e.compte.startsWith("70") && e.credit).map(operation));
  const qui = (e: Ecriture) => e.tiers || (/^copropri/i.test(e.nomCompte) ? "" : e.nomCompte) || (e.compte.length > 5 ? e.compte : "");
  const par = new Map<string, Map<string, Ecriture[]>>();
  for (const e of ecritures) {
    if (!e.compte.startsWith("450") || !e.debit || !qui(e) || !appels.has(operation(e))) continue;
    const m = par.get(qui(e)) ?? new Map<string, Ecriture[]>(), mois = e.date.slice(0, 7);
    m.set(mois, [...(m.get(mois) ?? []), e]); par.set(qui(e), m);
  }
  if (par.size < 4) return null;
  const tous = [...new Set([...par.values()].flatMap((m) => [...m.keys()]))].sort(), communs = tous.filter((x) => [...par.values()].filter((m) => m.has(x)).length >= par.size * 0.6);
  return [...par].flatMap(([nom, m]) => {
    const manquants = communs.filter((x) => !m.has(x)), habitude = mediane([...m.values()].map((l) => l.length));
    // Deux lots identiques donnent deux lignes égales à chaque appel : seul ce qui dépasse l'habitude est un double.
    const doubles = [...m.values()].flatMap((l) => (l.length > habitude ? l.filter((e, i) => l.findIndex((x) => x.debit === e.debit) < i).slice(0, l.length - habitude) : []));
    return manquants.length || doubles.length ? [{ nom, manquants, doubles, montant: mediane([...m.values()].map((l) => l.reduce((s, e) => s + e.debit, 0))) }] : [];
  });
}

/* ================= Doublons dissimulés */
const serieDe = (l: Facture[], f: Facture) => l.filter((x) => memeTiers(x, f) && libelle(x) === libelle(f)).length;
const parTiers = (factures: Facture[]) => { const m = new Map<string, Facture[]>(); for (const f of factures) if (f.montant < 0 && cleTiers(f.tiers)) m.set(cleTiers(f.tiers), [...(m.get(cleTiers(f.tiers)) ?? []), f]); return [...m.values()].map((l) => l.sort((a, b) => (a.date < b.date ? -1 : 1))); };

/** Facture recopiée avec un montant légèrement changé : même objet, même fournisseur, moins de 3 % d'écart ou chiffres intervertis. */
export function retouchees(factures: Facture[]): [Facture, Facture][] {
  return parTiers(factures).flatMap((l) => l.flatMap((f, i): [Facture, Facture][] => {
    const p = l.slice(0, i).findLast((x) => x.montant !== f.montant && !memePiece(x, f) && libelle(x) === libelle(f) && jours(x.date, f.date) <= 60
      && (Math.abs(x.montant - f.montant) <= Math.max(-x.montant, -f.montant) * 0.03 || interverti(x.montant, f.montant)) && !(etape(x) || etape(f)));
    // Un contrat dont le libellé ne change pas revient plusieurs fois : ce n'est pas une copie.
    return p && serieDe(l, f) === 2 ? [[p, f]] : [];
  }));
}
/** Facture découpée : deux à quatre factures d'un fournisseur font exactement le total d'une autre. */
export function decoupees(factures: Facture[]): { total: Facture; parts: Facture[] }[] {
  return parTiers(factures).flatMap((l) => l.filter((f) => -f.montant >= 20000).flatMap((total) => {
    const autres = l.filter((x) => x !== total && -x.montant < -total.montant && Math.abs(jours(x.date, total.date)) <= 120).slice(0, 14), solutions: Facture[][] = [];
    const chercher = (i: number, choisies: Facture[], reste: number) => {
      if (solutions.length > 1) return;
      if (!reste && choisies.length > 1) { solutions.push(choisies); return; }
      if (choisies.length < 4) for (let k = i; k < autres.length; k++) if (-autres[k].montant <= reste) chercher(k + 1, [...choisies, autres[k]], reste + autres[k].montant);
    };
    chercher(0, [], -total.montant);
    // Des mensualités toutes égales tombent juste par simple multiplication : sans valeur de preuve.
    return solutions.length === 1 && new Set(solutions[0].map((x) => x.montant)).size > 1 ? [{ total, parts: solutions[0] }] : [];
  }));
}
