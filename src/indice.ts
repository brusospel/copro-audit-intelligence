// Indice de performance et de transparence du syndic : une note sur 100 selon sept critères pondérés.
// Il mesure la tenue des comptes. La satisfaction des copropriétaires se mesure à part (avis.ts).
import { aTraiter, controler, QUESTIONS, type Bilan, type Constat, type Famille, type Gravite } from "./controles.ts";
import { jours } from "./format.ts";
import type { Dossier, Exercice, Statut, Suivi } from "./modele.ts";

/** Délai de réponse du syndic, en jours : un mois pour transmettre les pièces au conseil syndical (loi de 1965, article 21). */
export const DELAI_REPONSE = 30;
export type Critere = "fiabilite" | "transparence" | "banque" | "couts" | "fournisseurs" | "coproprietaires" | "justificatifs";
/** Les sept critères et leurs points, 100 au total. */
export const CRITERES: [Critere, string, number][] = [
  ["fiabilite", "Fiabilité comptable", 25], ["transparence", "Transparence des dépenses", 20], ["banque", "Rapprochement bancaire", 15], ["couts", "Maîtrise des coûts et des budgets", 15],
  ["fournisseurs", "Gestion des fournisseurs", 10], ["coproprietaires", "Suivi des copropriétaires", 10], ["justificatifs", "Justificatifs disponibles", 5],
];
export const PARTS = Object.fromEntries(CRITERES.map(([c, , n]) => [c, n])) as Record<Critere, number>;
const PARTICULIERS: Record<string, Critere> = { C06: "justificatifs", C08: "transparence", C11: "transparence", C15: "coproprietaires", C21: "transparence", P04: "fournisseurs", P07: "fournisseurs", P09: "justificatifs", V04: "justificatifs", V05: "justificatifs", V07: "couts" };
const PAR_FAMILLE: Record<Famille, Critere> = { comptabilite: "fiabilite", banque: "banque", charges: "couts", fournisseurs: "fournisseurs", syndic: "transparence", travaux: "banque", coproprietaires: "coproprietaires", gouvernance: "transparence" };
export const critereDe = (k: { code: string; famille: Famille }): Critere => PARTICULIERS[k.code] ?? PAR_FAMILLE[k.famille];
/** Poids des réponses du syndic à vos demandes, au sein du critère Transparence. */
const POIDS_REPONSES = 12;
/**
 * Importance de chaque contrôle : 3 ou 4 pour un devoir direct du syndic, 1 quand il n'est responsable qu'en partie (prix de l'énergie, impayés).
 * 0 : le contrôle informe mais ne dit rien de la gestion. Absent : 1.
 */
const POIDS: Record<string, number> = {
  C01: 3, C02: 2, C03: 2, C06: 3, C07: 3, C09: 2, C11: 3, C12: 3, C13: 2, C14: 1, C15: 3, C16: 1, C17: 3,
  B01: 4, B02: 4, B03: 2, B05: 4, B07: 2, B08: 3, B10: 3, B11: 2, B12: 2,
  P01: 2, P04: 2, P06: 2, P07: 3, P09: 3, P10: 3, P11: 3, S01: 3, S03: 2, S05: 2, S07: 3, S08: 3,
  C18: 2, C19: 2, C20: 3, C21: 1, B13: 2, V01: 2, V02: 3, V03: 3, V04: 4, V05: 1, V06: 2, V07: 1, V08: 3,
  F01: 2, F02: 3, F03: 4, F04: 3, T01: 2, T02: 2, T03: 0,
};
const POIDS_QUESTION: Record<Gravite, number> = { critique: 3, majeure: 2, mineure: 1, info: 0 };
const PERTE: Record<Gravite, number> = { critique: 0.9, majeure: 0.55, mineure: 0.25, info: 0 };
/** Chaque point critique retire en plus cette part au domaine : de bons résultats ailleurs ne doivent pas le masquer. */
const MALUS_CRITIQUE = 0.15;
/** Contrôles qui portent sur un poste ou un contrat entier : leurs écritures ne désignent pas un fait précis. */
const GLOBAUX = new Set(["C03", "C08", "B04", "B12", "P01", "P02", "P03", "P04", "P07", "S01", "S02", "V04", "V06", "V07", "C20"]);

export type Niveau = "ok" | "attention" | "alerte";
export const niveau = (note: number): Niveau => (note >= 85 ? "ok" : note >= 65 ? "attention" : "alerte");
export const verdict = (note: number) => (note >= 85 ? "Comptes bien tenus" : note >= 65 ? "Des points à éclaircir" : note >= 45 ? "Gestion fragile" : "Comptes peu fiables");

export interface Domaine { critere: Critere; nom: string; /** Points possibles, et obtenus. */ part: number; points: number | null; note: number | null; faits: number; total: number; couverture: number }
export interface Reponses {
  demandes: number; recues: number; enRetard: number;
  /** Délai moyen des réponses reçues, en jours. */
  delai: number | null; note: number | null; poids: number;
}
export interface Indice {
  /** null : pas assez de contrôles faits pour noter. */
  note: number | null; provisoire: boolean;
  /** Part des contrôles utiles qui ont pu être faits, de 0 à 1. */
  couverture: number;
  /** Note si le syndic justifiait tous les points encore ouverts. */
  potentiel: number | null;
  domaines: Domaine[]; reponses: Reponses;
  /** Ce qui baisse la note, du plus lourd au plus léger, avec les points que rendrait chaque point réglé. */
  freins: { constat: Constat; points: number }[];
}

/* ================= Suivi des demandes */
export function changerStatut(s: Suivi | undefined, statut: Statut, aujourdhui: string): Suivi {
  const n: Suivi = { ...s, note: s?.note ?? "", statut };
  if (statut === "ouverte") { delete n.demandeLe; delete n.reponduLe; }
  if (statut === "demandee") { n.demandeLe ||= aujourdhui; delete n.reponduLe; }
  // « Confirmée » ne dit pas si le syndic a répondu : l'utilisateur indique lui-même la date.
  if ((statut === "justifiee" || statut === "corrigee") && n.demandeLe) n.reponduLe ||= aujourdhui;
  return n;
}
/** Jours écoulés depuis une demande restée sans réponse ; null s'il n'y en a pas. */
export const attente = (s: Suivi | undefined, aujourdhui: string) => (s?.demandeLe && !s.reponduLe ? Math.max(0, jours(s.demandeLe, aujourdhui)) : null);
export const enRetard = (s: Suivi | undefined, aujourdhui: string) => (attente(s, aujourdhui) ?? 0) > DELAI_REPONSE;

function reponsesDe(ex: Exercice, aujourdhui: string): Reponses {
  const l = Object.values(ex.suivis).filter((s) => s.demandeLe), delais = l.filter((s) => s.reponduLe).map((s) => Math.max(0, jours(s.demandeLe!, s.reponduLe!)));
  const retard = l.filter((s) => enRetard(s, aujourdhui)).length, jugees = delais.length + retard;
  return {
    demandes: l.length, recues: delais.length, enRetard: retard, delai: delais.length ? Math.round(delais.reduce((a, b) => a + b, 0) / delais.length) : null,
    // À temps : 1. En retard : 0,5. Toujours rien après un mois : 0. Une demande récente n'est pas jugée.
    note: jugees ? (100 * delais.reduce((a, d) => a + (d <= DELAI_REPONSE ? 1 : 0.5), 0)) / jugees : null,
    // Une seule réponse ne suffit pas à juger : le poids est entier à partir de cinq.
    poids: POIDS_REPONSES * Math.min(1, jugees / 5),
  };
}

/* ================= Calcul */
/** Écarte les constats qui répètent un fait déjà compté par un autre contrôle. */
function faitsDistincts(constats: Constat[]): { comptes: Constat[]; repetes: Set<string> } {
  const comptes: Constat[] = [], repetes = new Set<string>(), vus = new Set<string>();
  const ids = (k: Constat) => [...k.ecritures, ...k.banque].map((x) => x.id);
  for (const k of constats) {
    const l = ids(k), global = GLOBAUX.has(k.code);
    const double = k.decoule || (!global && l.length > 0 && l.every((i) => vus.has(i)))
      || (k.code === "P03" && constats.some((x) => x.code === "P01" && x.poste && x.poste === k.poste))
      || (k.code === "P04" && constats.some((x) => x.code === "C07" && x.ecritures.every((e) => k.ecritures.includes(e))));
    if (double) { repetes.add(k.id); continue; }
    if (!global) l.forEach((i) => vus.add(i));
    comptes.push(k);
  }
  return { comptes, repetes };
}

export function indice(b: Bilan, aujourdhui: string): Indice {
  const { ex } = b.ctx, depenses = b.ctx.charges.reduce((s, e) => s + e.debit - e.credit, 0);
  const { comptes, repetes } = faitsDistincts(b.constats.filter((k) => aTraiter(ex, k) && k.gravite !== "info"));
  const perte = (k: Constat) => {
    // Moins de 0,5 % des dépenses : l'erreur pèse moitié moins, sauf si elle est critique.
    const faible = k.gravite !== "critique" && Boolean(k.enjeu) && k.enjeu! < depenses * 0.005;
    return PERTE[k.gravite] * (faible ? 0.5 : 1);
  };
  const utiles = b.controles.flatMap(({ controle: c, etat, manque }) => {
    const q = c.code.startsWith("G-") ? QUESTIONS.find((x) => `G-${x.id}` === c.code) : undefined;
    const poids = q ? POIDS_QUESTION[q.gravite] : POIDS[c.code] ?? 1;
    // Un contrôle remplacé par un autre, une question sans objet ou un fait déjà compté ailleurs ne jouent dans aucun sens.
    if (!poids || manque.startsWith("Remplacé") || (q && ex.reponses[q.id] === "sans-objet")) return [];
    const repete = b.constats.some((k) => k.code === c.code && repetes.has(k.id)) && !comptes.some((k) => k.code === c.code);
    return [{ code: c.code, critere: critereDe(c), poids, fait: etat !== "impossible", repete }];
  });
  const reponses = reponsesDe(ex, aujourdhui);

  const domaines = (l: Constat[]): Domaine[] => CRITERES.map(([critere, nom, part]) => {
    const tous = utiles.filter((c) => c.critere === critere), faits = tous.filter((c) => c.fait), notes = faits.filter((c) => !c.repete);
    const somme = (x: typeof tous) => x.reduce((s, c) => s + c.poids, 0), rep = critere === "transparence" && reponses.note !== null ? reponses.poids : 0, p = somme(notes) + rep;
    const obtenu = notes.reduce((s, c) => s + c.poids * l.filter((k) => k.code === c.code).reduce((n, k) => n * (1 - perte(k)), 1), 0) + (rep ? (rep * reponses.note!) / 100 : 0);
    const critiques = l.filter((k) => critereDe(k) === critere && k.gravite === "critique").length;
    const note = p ? (100 * obtenu / p) * (1 - MALUS_CRITIQUE) ** critiques : null;
    return { critere, nom, part, points: note === null ? null : (note * part) / 100, faits: faits.length, total: tous.length, couverture: tous.length ? somme(faits) / somme(tous) : 0, note };
  });
  const noter = (l: Constat[]): number | null => {
    // Un critère peu vérifié pèse moins : on ne juge pas sur ce qui n'a pas été regardé.
    const parts = domaines(l).filter((d) => d.note !== null).map((d) => ({ note: d.note!, poids: d.part * Math.max(d.couverture, 0.01) })), p = parts.reduce((s, x) => s + x.poids, 0);
    return p ? parts.reduce((s, x) => s + x.note * x.poids, 0) / p : null;
  };

  const d = domaines(comptes), applicables = d.filter((x) => x.total);
  const couverture = applicables.reduce((s, x) => s + PARTS[x.critere] * x.couverture, 0) / Math.max(1, applicables.reduce((s, x) => s + PARTS[x.critere], 0));
  const brut = ex.ecritures.length && couverture >= 0.4 ? noter(comptes) : null;
  if (brut === null) return { note: null, provisoire: true, couverture, potentiel: null, domaines: d, reponses, freins: [] };
  return {
    note: Math.round(brut), provisoire: couverture < 0.6, couverture, domaines: d, reponses,
    potentiel: Math.round(noter(comptes.filter((k) => ex.suivis[k.id]?.statut === "confirmee"))!),
    freins: comptes.map((constat) => ({ constat, points: noter(comptes.filter((k) => k !== constat))! - brut })).filter((x) => x.points >= 0.05).sort((x, y) => y.points - x.points),
  };
}

/** Indice de chaque exercice de la copropriété qui contient assez de données, du plus ancien au plus récent. */
export const evolution = (dossier: Dossier, aujourdhui: string) =>
  [...dossier.exercices].sort((a, b) => (a.fin < b.fin ? -1 : 1)).map((ex) => ({ ex, indice: indice(controler(dossier, ex), aujourdhui) })).filter((x) => x.indice.note !== null);
