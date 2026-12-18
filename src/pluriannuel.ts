// Plusieurs exercices côte à côte : dépenses par poste, fournisseurs arrivés ou partis, hausses anormales.
import { type Bilan } from "./controles.ts";
import { hausse, hausseForte, type Fiche } from "./fournisseurs.ts";
import { jours } from "./format.ts";
import type { Exercice } from "./modele.ts";
import { estCourante, nomCompte } from "./plan.ts";

export interface Case { montant: number | null; /** Évolution sur un an, à durée égale. */ evolution: number | null; anormal: boolean; factures: number; budget: number | null }
export interface LignePoste { compte: string; nom: string; courante: boolean; cases: Case[]; /** Évolution entre le premier et le dernier montant connus. */ totale: number | null }
export interface Pluriannuel {
  exercices: Exercice[]; postes: LignePoste[]; courantes: Case[]; total: Case[]; recettes: number[];
  arrives: { ex: Exercice; f: Fiche }[]; partis: { ex: Exercice; f: Fiche }[]; hausses: { f: Fiche; taux: number }[];
  exceptionnelles: { ex: Exercice; compte: string; montant: number }[];
}
const MINIMUM = 10000;

/** nombre : 3, 5 ou 10 derniers exercices ; 0 pour tous. Les exercices sans comptes sont laissés de côté. */
export function pluriannuel(bilans: Bilan[], l: Fiche[], nombre: number): Pluriannuel {
  const b = bilans.filter((x) => x.ctx.charges.length).sort((x, y) => (x.ctx.ex.debut < y.ctx.ex.debut ? -1 : 1)).slice(nombre ? -nombre : 0), exercices = b.map((x) => x.ctx.ex);
  const duree = exercices.map((e) => jours(e.debut, e.fin) + 1);
  const evoluer = (v: (number | null)[], courante: boolean, factures: number[], budgets: (number | null)[]): Case[] => v.map((montant, i) => {
    const avant = i ? v[i - 1] : null, ref = avant !== null && avant > 0 ? (Math.abs(duree[i] - duree[i - 1]) <= 15 ? avant : (avant * duree[i]) / duree[i - 1]) : null;
    const evolution = montant !== null && ref ? montant / ref - 1 : null;
    const anormal = courante && montant !== null && (evolution !== null ? evolution > exercices[i].parametres.toleranceAnnuelle / 100 && montant - ref! >= MINIMUM : i > 0 && montant >= 5 * MINIMUM && !avant);
    return { montant, evolution, anormal, factures: factures[i], budget: budgets[i] };
  });
  const comptes = [...new Set(b.flatMap((x) => x.postes.filter((p) => p.ecritures.length).map((p) => p.compte)))].sort();
  const postes = comptes.map((compte): LignePoste => {
    const p = b.map((x) => x.postes.find((y) => y.compte === compte)), v = p.map((x) => (x?.ecritures.length ? x.realise : 0));
    const cases = evoluer(v, estCourante(compte), p.map((x) => x?.factures.length ?? 0), p.map((x) => x?.budget ?? null)), connus = v.filter((x) => x > 0);
    return { compte, nom: nomCompte(compte), courante: estCourante(compte), cases, totale: connus.length > 1 ? connus.at(-1)! / connus[0] - 1 : null };
  });
  const somme = (garde: (p: LignePoste) => boolean) => evoluer(b.map((_, i) => postes.filter(garde).reduce((s, p) => s + (p.cases[i].montant ?? 0), 0)), true, b.map((_, i) => postes.filter(garde).reduce((s, p) => s + p.cases[i].factures, 0)), b.map((x) => x.ctx.budgetCourant || null));
  const ids = new Set(exercices.map((e) => e.id)), premier = exercices[0]?.id, dernier = exercices.at(-1)?.id;
  const presents = l.map((f) => ({ f, l: f.annees.filter((a) => ids.has(a.ex.id) && a.total > 0) })).filter((x) => x.l.length);
  return {
    exercices, postes, courantes: somme((p) => p.courante), total: somme(() => true), recettes: b.map((x) => recettesDe(x)),
    arrives: presents.flatMap(({ f, l: a }) => (a[0].ex.id !== premier ? [{ ex: a[0].ex, f }] : [])),
    partis: presents.flatMap(({ f, l: a }) => (a.at(-1)!.ex.id !== dernier ? [{ ex: a.at(-1)!.ex, f }] : [])),
    hausses: presents.flatMap(({ f, l: a }) => { const taux = a.length > 1 ? hausse(f) : null; return taux !== null && hausseForte(f) ? [{ f, taux }] : []; }).sort((x, y) => y.taux - x.taux),
    exceptionnelles: b.flatMap((x) => x.postes.filter((p) => !estCourante(p.compte) && p.realise > 0).map((p) => ({ ex: x.ctx.ex, compte: p.compte, montant: p.realise }))),
  };
}
/** Recettes de l'exercice : appels de fonds et autres produits ; à défaut, les provisions appelées ; 0 si elles ne sont pas connues. */
export const recettesDe = (b: Bilan) => -b.ctx.solde("7") || b.ctx.ex.coproprietaires.reduce((s, p) => s + (p.appels ?? 0), 0);
