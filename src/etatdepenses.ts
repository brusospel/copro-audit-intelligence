// Lecture de secours d'un « état des dépenses » scanné : quand les colonnes ne se retrouvent pas, on lit ligne par ligne.
// Chaque ligne d'écriture commence par une date ; le compte vient de l'intitulé qui précède (« 61500300 Travaux divers »).
import { lireDate, lireMontant } from "./lecture.ts";

export const ENTETE_DEPENSES = ["Date", "Compte", "Nom du compte", "Libellé", "Montant"];
const MONTANT = /^-?\d+[.,]\d{2}-?$/;
const COMPTE = /(?:^|\s)([67]\d{7})\s+([^\d].*)$/;
const ECRITURE = /^(?:\S{1,2}\s+)?(\d{2}[/.]\d{2}[/.]\d{4})\s+(.+)$/;

/** Lignes de texte du document, dans l'ordre. Renvoie les lignes à six colonnes au plus, ou null si rien ne ressemble à un état des dépenses. */
export function lireEtatDepenses(lignes: string[]): string[][] | null {
  const sortie: string[][] = [];
  let compte = "", nom = "";
  for (const brut of lignes) {
    const l = brut.replace(/\s+/g, " ").trim();
    const c = COMPTE.exec(l);
    if (c && !ECRITURE.test(l)) { compte = c[1]; nom = c[2].trim(); continue; }
    const e = ECRITURE.exec(l);
    if (!e || !compte) continue;
    const date = lireDate(e[1]);
    if (!date) continue;
    const mots = e[2].split(" ");
    // Le premier montant de la ligne est celui de l'écriture ; les suivants sont des totaux.
    const i = mots.findIndex((m) => MONTANT.test(m)), libelle = i < 0 ? mots : mots.slice(0, i), montant = i < 0 ? "" : mots[i];
    sortie.push([date, compte, nom, libelle.join(" ").trim(), montant && lireMontant(montant) !== null ? montant.replace(".", ",") : ""]);
  }
  return sortie.length ? [ENTETE_DEPENSES, ...sortie] : null;
}
