// Croise la comptabilité du syndic et les relevés de banque.
import { jours, sansAccent } from "./format.ts";
import type { CompteBancaire, Ecriture, Exercice, Mouvement } from "./modele.ts";
import { estCharge, estTresorerie } from "./plan.ts";

/** Ce qu'on cherche en banque : une écriture de trésorerie, ou une facture entière. montant est signé comme sur le relevé. */
export interface Unite { ecritures: Ecriture[]; date: string; montant: number; texte: string; comptes: string[] | null }
export interface Lien { banque: Mouvement[]; unites: Unite[]; type: "exact" | "groupe" | "ecart" | "manuel"; ecart: number; delai: number }
export interface Appariement { liens: Lien[]; banqueSeule: Mouvement[]; unitesSeules: Unite[]; parBanque: Map<string, Lien>; parEcriture: Map<string, Lien> }
export interface Facture extends Unite { id: string; piece: string; tiers: string; compte: string }

const VIDES = new Set(("facture fact factures fac vir virement virements sepa prlv prelevement prelevements prelevt cheque cheques chq chque paiement reglement regl emis recu inst europeen carte remise " +
  "les des une par pour sur avec sans aux votre notre ref num numero date janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre janv fevr avr juil sept oct nov dec " +
  "trimestre semestre annee mois copropriete syndicat sdc copro sas sarl eurl sasu societe ste entreprise ets france").split(" "));
const memoire = new Map<string, string[]>();
/** Mots utiles d'un libellé. Les nombres de quatre chiffres et plus (pièce, chèque) comptent, pas les années. */
export function mots(s: string): string[] {
  let m = memoire.get(s);
  if (!m) { if (memoire.size > 50000) memoire.clear(); memoire.set(s, (m = decouper(s))); }
  return m;
}
const decouper = (s: string): string[] => [...new Set(sansAccent(s).split(/[^a-z0-9]+/).filter((m) => (/\d/.test(m) ? m.length >= 4 && !/^20\d\d$/.test(m) : m.length >= 3 && !VIDES.has(m))))];
export function ressemblance(a: string, b: string): number {
  const x = mots(a), y = mots(b);
  if (!x.length || !y.length) return 0;
  const [court, long] = x.length < y.length ? [x, y] : [y, x];
  // Les banques tronquent les libellés : « PLOMB » vaut « PLOMBERIE ».
  const communs = court.filter((m) => long.some((n) => n === m || (m.length >= 5 && n.startsWith(m)) || (n.length >= 5 && m.startsWith(n)))).length;
  return communs / Math.min(court.length, 3);
}
/** Deux montants formés des mêmes chiffres dans un autre ordre : erreur de saisie classique. */
export const interverti = (a: number, b: number) => a !== b && (a - b) % 9 === 0 && [...`${Math.abs(a)}`].sort().join("") === [...`${Math.abs(b)}`].sort().join("");

export const estANouveau = (e: Ecriture) => /^(an|ran|anx|anv)$/i.test(e.journal) || /\ba[- ]?nouveaux?\b|\bran\b|solde (anterieur|initial|reporte)|reprise (de|des) soldes?/.test(sansAccent(e.libelle));

/** Nom du fournisseur d'une écriture, déduit du libellé quand il n'est pas donné. */
export function tiersDe(e: Ecriture): string {
  if (e.tiers) return e.tiers;
  if (e.compte.startsWith("401") && e.nomCompte && !/fournisseur|facture/i.test(e.nomCompte)) return e.nomCompte;
  return mots(e.libelle).filter((m) => !/\d/.test(m)).slice(0, 2).join(" ");
}
export const cleTiers = (nom: string) => mots(nom).slice(0, 2).join(" ");

/** Regroupe les lignes de charge d'une même facture, ventilée ou non sur plusieurs comptes. */
export function facturesDe(ecritures: Ecriture[]): Facture[] {
  const fournisseurs = new Map<string, Ecriture>();
  for (const e of ecritures) if (e.piece && e.compte.startsWith("401") && e.credit) fournisseurs.set(`${e.piece}|${e.date}`, e);
  const groupes = new Map<string, { ecritures: Ecriture[]; tiers: string }>();
  for (const e of ecritures) {
    if (!estCharge(e.compte)) continue;
    const f = e.piece ? fournisseurs.get(`${e.piece}|${e.date}`) : undefined;
    const tiers = e.tiers || (f && (f.tiers || tiersDe(f))) || tiersDe(e);
    // Même pièce, même jour, même fournisseur, mais comptes différents : une seule facture. Sur le même compte, deux lignes égales restent distinctes.
    let cle = e.piece ? `${e.piece}|${e.date}|${cleTiers(tiers)}` : e.id;
    while (groupes.get(cle)?.ecritures.some((x) => x.compte === e.compte && x.debit === e.debit && x.credit === e.credit)) cle += "+";
    const g = groupes.get(cle);
    if (g) g.ecritures.push(e); else groupes.set(cle, { ecritures: [e], tiers });
  }
  return [...groupes.values()].map((g) => {
    const p = g.ecritures[0];
    return {
      id: p.id, ecritures: g.ecritures, date: p.date, montant: -g.ecritures.reduce((s, e) => s + e.debit - e.credit, 0),
      texte: `${g.tiers} ${p.libelle} ${p.piece}`, comptes: null, piece: p.piece, tiers: g.tiers, compte: p.compte,
    };
  }).filter((f) => f.montant !== 0);
}

/** Comptes bancaires possibles pour un compte comptable ; null si rien ne permet de trancher. */
function comptesPour(compte: string, comptes: CompteBancaire[]): string[] | null {
  const n = Math.max(0, ...comptes.map((c) => (c.compte && compte.startsWith(c.compte) ? c.compte.length : 0)));
  return n ? comptes.filter((c) => c.compte.length === n && compte.startsWith(c.compte)).map((c) => c.id) : null;
}

export function unitesTresorerie(ex: Exercice): Unite[] {
  return ex.ecritures.filter((e) => estTresorerie(e.compte) && !estANouveau(e)).map((e) => ({
    ecritures: [e], date: e.date, montant: e.debit - e.credit, texte: `${e.tiers} ${e.libelle} ${e.piece}`, comptes: comptesPour(e.compte, ex.comptesBancaires),
  }));
}

export interface Reglages { avant: number; apres: number; delaiSansIndice: number; ecarts: boolean }

export function apparier(unites: Unite[], mouvements: Mouvement[], o: Reglages, ex?: Exercice): Appariement {
  const liens: Lien[] = [];
  const libresB = new Set(mouvements), libresU = new Set(unites.filter((u) => u.montant !== 0));
  const lier = (banque: Mouvement[], us: Unite[], type: Lien["type"]) => {
    banque.forEach((b) => libresB.delete(b)); us.forEach((u) => libresU.delete(u));
    const somme = (l: { montant: number }[]) => l.reduce((s, x) => s + x.montant, 0);
    liens.push({ banque, unites: us, type, ecart: somme(banque) - somme(us), delai: banque.length && us.length ? jours(us[0].date, banque[0].date) : 0 });
  };
  const compatible = (u: Unite, b: Mouvement) => !u.comptes || u.comptes.includes(b.compteId);

  // 1. Choix de l'utilisateur.
  if (ex?.liens.length) {
    const b = new Map(mouvements.map((m) => [m.id, m])), u = new Map(unites.flatMap((x) => x.ecritures.map((e) => [e.id, x] as const)));
    for (const l of ex.liens) {
      const bs = l.banque.flatMap((i) => b.get(i) ?? []), us = [...new Set(l.ecritures.flatMap((i) => u.get(i) ?? []))];
      if (bs.length && us.length) lier(bs, us, "manuel");
    }
  }
  const exclus = new Set(ex?.delies ?? []);
  const auto = () => [...libresB].filter((m) => !exclus.has(m.id));

  // 2. Même montant, un pour un. Les paires les plus proches (date et libellé) passent d'abord.
  const parMontant = new Map<number, Unite[]>();
  for (const u of libresU) parMontant.set(u.montant, [...(parMontant.get(u.montant) ?? []), u]);
  const paires: { b: Mouvement; u: Unite; note: number }[] = [];
  for (const b of auto()) for (const u of parMontant.get(b.montant) ?? []) {
    const d = jours(u.date, b.date);
    if (!compatible(u, b) || d < -o.avant || d > o.apres) continue;
    const r = ressemblance(u.texte, b.libelle);
    if (!r && Math.abs(d) > o.delaiSansIndice) continue;
    // Un paiement suit sa facture : le précéder est possible, mais bien moins probable.
    paires.push({ b, u, note: (d < 0 ? 30 - 2 * d : d) - 40 * r });
  }
  paires.sort((x, y) => x.note - y.note);
  for (const { b, u } of paires) if (libresB.has(b) && libresU.has(u)) lier([b], [u], "exact");

  // 3. Un mouvement pour plusieurs écritures : remise de chèques, factures réglées ensemble.
  for (const b of auto()) {
    const proches = [...libresU].filter((u) => compatible(u, b) && Math.sign(u.montant) === Math.sign(b.montant) && Math.abs(u.montant) < Math.abs(b.montant)
      && jours(u.date, b.date) >= -o.avant && jours(u.date, b.date) <= Math.min(o.apres, 75)).sort((x, y) => (x.date < y.date ? -1 : 1));
    const groupe = memeJour(proches, b) ?? memeTiers(proches, b) ?? sousSomme(proches, b);
    if (groupe) lier([b], groupe, "groupe");
  }
  // 4. Plusieurs mouvements du même jour pour une seule écriture : prélèvements regroupés en comptabilité.
  const parJour = new Map<string, Mouvement[]>();
  for (const b of auto()) { const k = `${b.compteId}|${b.date}|${Math.sign(b.montant)}`; parJour.set(k, [...(parJour.get(k) ?? []), b]); }
  for (const bs of parJour.values()) {
    if (bs.length < 2) continue;
    const total = bs.reduce((s, b) => s + b.montant, 0);
    const u = [...libresU].find((x) => x.montant === total && compatible(x, bs[0]) && Math.abs(jours(x.date, bs[0].date)) <= 10);
    if (u) lier(bs, [u], "groupe");
  }
  // 5. Montant différent mais même opération, d'après le libellé et la date.
  if (o.ecarts) {
    const douteux: { b: Mouvement; u: Unite; note: number }[] = [];
    for (const b of auto()) for (const u of libresU) {
      if (!compatible(u, b) || Math.sign(u.montant) !== Math.sign(b.montant)) continue;
      const d = jours(u.date, b.date), r = ressemblance(u.texte, b.libelle);
      const e = Math.abs(b.montant - u.montant) / Math.max(Math.abs(b.montant), Math.abs(u.montant));
      if (d < -o.avant || d > 30 || r < 0.34 || (e > 0.25 && !interverti(b.montant, u.montant))) continue;
      douteux.push({ b, u, note: e * 100 + Math.abs(d) - 40 * r });
    }
    douteux.sort((x, y) => x.note - y.note);
    for (const { b, u } of douteux) if (libresB.has(b) && libresU.has(u)) lier([b], [u], "ecart");
  }
  return {
    liens, banqueSeule: [...libresB], unitesSeules: [...libresU],
    parBanque: new Map(liens.flatMap((l) => l.banque.map((b) => [b.id, l] as const))),
    parEcriture: new Map(liens.flatMap((l) => l.unites.flatMap((u) => u.ecritures.map((e) => [e.id, l] as const)))),
  };
}

const somme = (us: Unite[]) => us.reduce((s, u) => s + u.montant, 0);
function memeJour(us: Unite[], b: Mouvement): Unite[] | null {
  for (const jour of new Set(us.map((u) => u.date))) {
    const g = us.filter((u) => u.date === jour);
    if (g.length > 1 && somme(g) === b.montant && Math.abs(jours(jour, b.date)) <= 20) return g;
  }
  return null;
}
/** Factures consécutives d'un même fournisseur nommé sur le relevé. */
function memeTiers(us: Unite[], b: Mouvement): Unite[] | null {
  const g = us.filter((u) => ressemblance(u.texte, b.libelle) >= 0.34);
  for (let i = 0; i < g.length; i++) {
    let s = 0;
    for (let j = i; j < Math.min(g.length, i + 12); j++) { s += g[j].montant; if (j > i && s === b.montant) return g.slice(i, j + 1); }
  }
  return null;
}
/** Deux à quatre écritures proches dont la somme tombe juste, seulement s'il n'y a qu'une solution. */
function sousSomme(us: Unite[], b: Mouvement): Unite[] | null {
  const g = us.filter((u) => Math.abs(jours(u.date, b.date)) <= 5);
  if (g.length < 2 || g.length > 14) return null;
  const solutions: Unite[][] = [];
  const chercher = (i: number, choisis: Unite[], reste: number) => {
    if (solutions.length > 1) return;
    if (reste === 0 && choisis.length > 1) { solutions.push(choisis); return; }
    if (choisis.length === 4) return;
    for (let k = i; k < g.length; k++) chercher(k + 1, [...choisis, g[k]], reste - g[k].montant);
  };
  chercher(0, [], b.montant);
  return solutions.length === 1 ? solutions[0] : null;
}
