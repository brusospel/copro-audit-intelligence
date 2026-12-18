// Erreurs de lecture d'un scan : la ligne est rectifiée pour toute l'application, et garde ce qui avait été lu.
import { cleCorrection } from "./corrections.ts";
import { date, euros } from "./format.ts";
import type { Dossier, Ecriture, Exercice, Mouvement } from "./modele.ts";

export type Ligne = Ecriture | Mouvement;
export interface Rectifiee { ex: Exercice; l: Ligne }
export const estMouvement = (l: Ligne): l is Mouvement => "compteId" in l;

function changer(d: Dossier, exerciceId: string, id: string, f: <T extends Ligne>(l: T) => T): Dossier {
  return { ...d, exercices: d.exercices.map((e) => e.id !== exerciceId ? e : {
    ...e, ecritures: e.ecritures.map((l) => (l.id === id ? f(l) : l)),
    mouvements: e.mouvements.some((l) => l.id === id) ? e.mouvements.map((l) => (l.id === id ? f(l) : l)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) : e.mouvements,
  }) };
}
/** L'identifiant ne change pas : suivis, rapprochements et nouvel import du même fichier retrouvent la ligne. Une correction posée sur la mauvaise lecture est retirée. */
export function rectifier(d: Dossier, exerciceId: string, id: string, champs: Partial<Ecriture> | Partial<Mouvement>): Dossier {
  const r = changer(d, exerciceId, id, (l) => {
    const { lu, ...reste } = l, origine = { ...reste, ...lu } as Record<string, unknown>, neuve = { ...reste, ...champs } as Record<string, unknown>;
    const ecarts = Object.fromEntries(Object.keys(neuve).filter((k) => neuve[k] !== origine[k]).map((k) => [k, origine[k]]));
    return (Object.keys(ecarts).length ? { ...neuve, lu: ecarts } : neuve) as unknown as typeof l;
  });
  return { ...r, corrections: r.corrections?.filter((c) => cleCorrection(c) !== cleCorrection({ exerciceId, ecritureId: id })) };
}
export const retablir = (d: Dossier, exerciceId: string, id: string): Dossier => changer(d, exerciceId, id, (l) => { const { lu, ...reste } = l; return { ...reste, ...lu } as typeof l; });
export const rectifiees = (d: Dossier): Rectifiee[] => d.exercices.flatMap((ex) => [...ex.ecritures, ...ex.mouvements].filter((l) => l.lu).map((l) => ({ ex, l })));

/** Ce que l'application avait lu : « montant 750,00 €, pièce FA-1 ». */
export function direLu(l: Ligne): string {
  const u = l.lu as (Partial<Ecriture> & Partial<Mouvement>) | undefined, m = (c: number) => (c ? euros(c) : "vide");
  if (!u) return "";
  return [u.montant !== undefined && `montant ${euros(u.montant)}`, u.debit !== undefined && `débit ${m(u.debit)}`, u.credit !== undefined && `crédit ${m(u.credit)}`, u.date !== undefined && `date ${date(u.date)}`,
    u.compte !== undefined && `compte ${u.compte || "vide"}`, u.piece !== undefined && `pièce ${u.piece || "vide"}`, u.libelle !== undefined && `libellé « ${u.libelle} »`].filter(Boolean).join(", ");
}
