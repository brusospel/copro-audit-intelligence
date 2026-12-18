// Range ce qui vient d'être lu dans les bons exercices, en créant ceux qui manquent.
import { jours, plusJours } from "./format.ts";
import type { LigneLue, Nature, Resultat } from "./lecture.ts";
import { fusionner, nouvelExercice, type Dossier, type Ecriture, type Exercice, type Mouvement, type Piece, type TypePiece } from "./modele.ts";

export interface Dates { debut: string; fin: string }
/** Exercice de même calendrier que le modèle et qui contient ce jour. */
export function datesPour(jour: string, modele: Dates): Dates {
  const an = +jour.slice(0, 4);
  // Un exercice de douze mois se décale d'année en année ; sinon, année civile.
  if (Math.abs(jours(modele.debut, modele.fin) - 364.5) < 2) for (const a of [an, an - 1]) { const debut = `${a}${modele.debut.slice(4)}`, fin = plusJours(`${a + 1}${modele.debut.slice(4)}`, -1); if (jour >= debut && jour <= fin) return { debut, fin }; }
  return { debut: `${an}-01-01`, fin: `${an}-12-31` };
}
export const exerciceDe = (d: Dossier, jour: string) => d.exercices.find((e) => jour >= e.debut && jour <= e.fin);
const chevauche = (d: Dossier, p: Dates) => d.exercices.some((e) => p.debut <= e.fin && p.fin >= e.debut);

/** « dates » répartit les lignes selon leur date ; sinon, l'exercice choisi ou à créer. */
export type Ou = "dates" | { id: string } | Dates;
export interface Rangement { nature: Nature; r: Resultat; compteId: string; remplacer: boolean; ou: Ou; source: string; ouvert: Exercice }
const CHAMPS = { ecritures: "ecritures", budget: "budget", coproprietaires: "coproprietaires", balance: "balance" } as const;
const TYPE: Record<Nature, TypePiece> = { ecritures: "grand-livre", banque: "releve", budget: "budget", coproprietaires: "decompte", balance: "balance" };
export const typeDe = (n: Nature) => TYPE[n];

/** Part des lignes datées qui sort de l'exercice ouvert. */
export const horsExercice = (r: Resultat, e: Dates) => { const l = (r.lignes as { date?: string }[]).filter((x) => x.date); return l.length ? l.filter((x) => x.date! < e.debut || x.date! > e.fin).length / l.length : 0; };

/** Réimporter un document, même en remplaçant ses lignes, ne ramène pas une erreur de lecture déjà rectifiée. */
function garderRectifiees<T extends { id: string }>(avant: T[], l: T[]): T[] {
  const m = new Map(avant.filter((x) => (x as { lu?: unknown }).lu).map((x) => [x.id, x]));
  return m.size ? l.map((x) => m.get(x.id) ?? x) : l;
}

export function ranger(d: Dossier, { nature, r, compteId, remplacer, ou, source, ouvert }: Rangement): { dossier: Dossier; ajoutees: number; crees: Exercice[]; ids: string[] } {
  const crees: Exercice[] = [], groupes = new Map<string, LigneLue[]>();
  let exercices = [...d.exercices], ajoutees = 0;
  const trouver = (p: Dates): Exercice => {
    const e = exercices.find((x) => x.debut === p.debut && x.fin === p.fin);
    if (e) return e;
    const n = nouvelExercice(p.debut, p.fin, { parametres: { ...ouvert.parametres, forfaitSyndic: 0, cotisationTravaux: 0, planTravaux: 0 } });
    exercices.push(n); crees.push(n);
    return n;
  };
  const choisi = ou === "dates" ? ouvert : "id" in ou ? exercices.find((e) => e.id === ou.id) ?? ouvert : trouver(ou);
  for (const l of r.lignes) {
    const jour = "date" in l ? l.date : "";
    let e = choisi;
    if (ou === "dates" && jour) {
      e = exercices.find((x) => jour >= x.debut && jour <= x.fin)!;
      if (!e) { const p = datesPour(jour, ouvert); e = chevauche({ ...d, exercices }, p) ? choisi : trouver(p); }
    }
    groupes.set(e.id, [...(groupes.get(e.id) ?? []), "date" in l ? { ...l, source } : l]);
  }
  exercices = exercices.map((e) => {
    const l = groupes.get(e.id);
    if (!l) return e;
    if (nature === "banque") {
      const m = garderRectifiees(e.mouvements, l as Mouvement[]), avant = remplacer ? [] : e.mouvements.filter((x) => x.compteId === compteId), tout = fusionner(avant, m), dates = m.map((x) => x.date).sort();
      ajoutees += tout.length - avant.length;
      // Les soldes imprimés ne valent que s'ils encadrent l'exercice : d'après leur date, sinon d'après le mois des mouvements.
      const proche = (le: string | null, borne: string, mouvement: string) => (le ? Math.abs(jours(le, borne)) <= 5 : mouvement.slice(0, 7) === borne.slice(0, 7)), seul = groupes.size === 1;
      const ouvre = r.ouverture !== null && proche(r.ouvertureLe, e.debut, dates[0]) && (seul || r.ouvertureLe), ferme = r.cloture !== null && proche(r.clotureLe, e.fin, dates.at(-1)!) && (seul || r.clotureLe);
      return { ...e, mouvements: [...e.mouvements.filter((x) => x.compteId !== compteId), ...tout].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), comptesBancaires: e.comptesBancaires.map((c) => (c.id === compteId ? { ...c, ouverture: ouvre ? r.ouverture : c.ouverture, cloture: ferme ? r.cloture : c.cloture } : c)) };
    }
    const champ = CHAMPS[nature], avant = remplacer ? [] : (e[champ] as { id: string }[]), tout = fusionner(avant, garderRectifiees(e[champ] as { id: string }[], l as { id: string }[]));
    ajoutees += tout.length - avant.length;
    return { ...e, [champ]: tout as Ecriture[] };
  });
  return { dossier: { ...d, exercices }, ajoutees, crees, ids: [...groupes.keys()] };
}

/** Ajoute des documents sans reprendre ceux déjà présents : même empreinte, même fichier. */
export function ajouterPieces(d: Dossier, l: Piece[]): Dossier {
  const connues = new Set((d.pieces ?? []).map((p) => p.id));
  return { ...d, pieces: [...(d.pieces ?? []), ...l.filter((p) => !connues.has(p.id) && connues.add(p.id))] };
}
