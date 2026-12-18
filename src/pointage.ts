// Le pointage : chaque facture et chaque sortie d'argent, une par une, avec le résultat des contrôles.
import { aTraiter, type Bilan, type Constat } from "./controles.ts";
import type { Mouvement } from "./modele.ts";
import type { Facture, Lien } from "./rapprochement.ts";

/** Contrôles qui signalent un double, et ceux qui signalent une écriture, une facture ou un paiement qui manque. */
export const DOUBLES = new Set(["C07", "C13", "C17", "C18", "C19", "B10", "P04", "V08"]);
export const MANQUES = new Set(["B01", "B02", "P09", "C11", "C14", "C16", "P11"]);
export const estDouble = (k: Constat) => DOUBLES.has(k.code) || (k.code === "C15" && k.id.endsWith("-double"));
export const estManque = (k: Constat) => MANQUES.has(k.code) || (k.code === "C15" && k.id.endsWith("-manque"));

export interface LigneFacture { f: Facture; double: Constat | null; lien: Lien | null; impayee: Constat | null; constats: Constat[]; verifiee: boolean }
export interface Sortie { m: Mouvement; ecrite: boolean; constat: Constat | null }
export interface Pointage {
  factures: LigneFacture[];
  /** Sorties du compte courant qui ne paient aucune facture de l'exercice. */
  sorties: Sortie[];
  doubles: Constat[]; manques: Constat[];
}

export function pointer(b: Bilan): Pointage {
  const { ctx } = b, ouverts = b.constats.filter((k) => aTraiter(ctx.ex, k) && k.gravite !== "info");
  const parEcriture = new Map<string, Constat[]>();
  // Un dépassement de budget touche toutes les factures du poste sans rien dire de chacune : seuls les faits précis comptent ici.
  for (const k of ouverts) if (estDouble(k) ? k.code !== "P04" : estManque(k) || ["C02", "C06", "B03", "B13", "C03", "C04", "C21", "V03"].includes(k.code)) for (const e of k.ecritures) parEcriture.set(e.id, [...(parEcriture.get(e.id) ?? []), k]);
  const factures = ctx.factures.map((f): LigneFacture => {
    const constats = [...new Set(f.ecritures.flatMap((e) => parEcriture.get(e.id) ?? []))], lien = ctx.trace?.parEcriture.get(f.id) ?? null;
    return { f, constats, lien, double: constats.find(estDouble) ?? null, impayee: constats.find((k) => k.code === "C14") ?? null, verifiee: !constats.length && Boolean(f.piece) && (f.montant > 0 || (Boolean(lien) && !lien!.ecart)) };
  }).sort((x, y) => (x.f.date < y.f.date ? -1 : x.f.date > y.f.date ? 1 : 0));
  const courants = new Set(ctx.ex.comptesBancaires.filter((c) => c.type === "courant").map((c) => c.id));
  // Un virement vers le fonds de travaux reste dans la copropriété.
  const versTravaux = new Map<string, number>();
  for (const m of ctx.ex.mouvements) if (!courants.has(m.compteId) && m.montant > 0) versTravaux.set(`${m.date}|${m.montant}`, (versTravaux.get(`${m.date}|${m.montant}`) ?? 0) + 1);
  const sorties = !ctx.trace ? [] : ctx.ex.mouvements.filter((m) => m.montant < 0 && courants.has(m.compteId) && !ctx.trace!.parBanque.has(m.id)).filter((m) => {
    const k = `${m.date}|${-m.montant}`, n = versTravaux.get(k) ?? 0;
    if (n) versTravaux.set(k, n - 1);
    return !n;
  }).map((m) => ({ m, ecrite: Boolean(ctx.rapprochement?.parBanque.has(m.id)), constat: ouverts.find((k) => k.code === "B01" && k.banque.includes(m)) ?? null }));
  return { factures, sorties, doubles: ouverts.filter(estDouble), manques: ouverts.filter(estManque) };
}
