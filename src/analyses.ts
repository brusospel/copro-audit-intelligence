// Calculs sur tous les exercices à la fois, faits une seule fois par état du dossier.
import { controler, type Bilan } from "./controles.ts";
import { aujourdhui, date } from "./format.ts";
import { fiches, type Fiche } from "./fournisseurs.ts";
import { indice, type Indice } from "./indice.ts";
import type { Dossier, Exercice } from "./modele.ts";

export interface Tout { bilans: Bilan[]; fiches: Fiche[]; annees: { ex: Exercice; indice: Indice }[] }
const dejaFaits = new WeakMap<Dossier, Tout>();
export function toutAnalyser(d: Dossier): Tout {
  let t = dejaFaits.get(d);
  if (!t) {
    const bilans = [...d.exercices].sort((a, b) => (a.debut < b.debut ? -1 : 1)).map((e) => controler(d, e)), jour = aujourdhui();
    t = { bilans, fiches: fiches(d, bilans), annees: bilans.map((b) => ({ ex: b.ctx.ex, indice: indice(b, jour) })).filter((x) => x.indice.note !== null) };
    dejaFaits.set(d, t);
  }
  return t;
}
const civil = (e: Exercice) => e.debut.endsWith("-01-01") && e.fin.endsWith("-12-31") && e.debut.slice(0, 4) === e.fin.slice(0, 4);
export const nomExercice = (e: Exercice) => (civil(e) ? `Exercice ${e.debut.slice(0, 4)}` : `${date(e.debut)} au ${date(e.fin)}`);
/** « 2025 », ou « 2024-25 » quand l'exercice est à cheval. */
export const nomCourt = (e: Exercice) => (e.debut.slice(0, 4) === e.fin.slice(0, 4) ? e.debut.slice(0, 4) : `${e.debut.slice(0, 4)}-${e.fin.slice(2, 4)}`);
