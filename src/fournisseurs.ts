// Une fiche par fournisseur, tous exercices confondus.
import { aTraiter, type Bilan, type Constat } from "./controles.ts";
import type { Dossier, Exercice, Piece } from "./modele.ts";
import { memeFournisseur } from "./pieces.ts";
import { compteOfficiel, posteDe } from "./plan.ts";
import { cleTiers, type Facture } from "./rapprochement.ts";

export interface AnneeFournisseur { ex: Exercice; factures: Facture[]; total: number; /** Montant habituel d'une facture, en centimes. */ habituel: number; payees: number | null }
export interface Fiche {
  cle: string; nom: string; annees: AnneeFournisseur[]; nombre: number; total: number; postes: string[];
  sirets: string[]; ibans: { iban: string; piece: Piece }[]; contrats: Piece[]; pieces: Piece[]; constats: { ex: Exercice; k: Constat }[];
  /** Plusieurs anomalies importantes, ou les mêmes sur deux exercices. */
  risque: "ok" | "attention" | "alerte"; syndic: boolean;
}
const mediane = (l: number[]) => { const t = [...l].sort((a, b) => a - b), n = t.length >> 1; return !t.length ? 0 : t.length % 2 ? t[n] : Math.round((t[n - 1] + t[n]) / 2); };

export function fiches(dossier: Dossier, bilans: Bilan[]): Fiche[] {
  const r: Fiche[] = [], parCle = new Map<string, Fiche>();
  const trouver = (nom: string, creer: boolean): Fiche | undefined => {
    const cle = cleTiers(nom);
    if (!cle) return undefined;
    let f = parCle.get(cle) ?? r.find((x) => memeFournisseur(x.nom, nom));
    if (!f && creer) r.push((f = { cle, nom, annees: [], nombre: 0, total: 0, postes: [], sirets: [], ibans: [], contrats: [], pieces: [], constats: [], risque: "ok", syndic: Boolean(dossier.copro.syndic) && memeFournisseur(dossier.copro.syndic, nom) }));
    if (f) parCle.set(cle, f);
    return f;
  };
  for (const b of [...bilans].sort((x, y) => (x.ctx.ex.debut < y.ctx.ex.debut ? -1 : 1))) {
    const ex = b.ctx.ex;
    for (const f of b.ctx.factures) {
      const x = trouver(f.tiers, true);
      if (!x) continue;
      let a = x.annees.find((y) => y.ex === ex);
      if (!a) x.annees.push((a = { ex, factures: [], total: 0, habituel: 0, payees: b.ctx.trace ? 0 : null }));
      a.factures.push(f); a.total -= f.montant; x.total -= f.montant; x.nombre++;
      if (a.payees !== null && b.ctx.trace!.parEcriture.has(f.id)) a.payees++;
      const p = posteDe(f.compte);
      if (p && !x.postes.includes(p)) x.postes.push(p);
    }
    const parEcriture = new Map<string, Fiche>();
    for (const x of r) for (const f of x.annees.find((y) => y.ex === ex)?.factures ?? []) for (const e of f.ecritures) parEcriture.set(e.id, x);
    for (const k of b.constats) {
      // Un constat sur tout un poste ou toute la comptabilité ne vise aucun fournisseur en particulier.
      if (k.gravite === "info" || ["V04", "P01", "P02", "P03", "C03", "C08", "C20"].includes(k.code)) continue;
      const vises = new Set([...k.ecritures.flatMap((e) => parEcriture.get(e.id) ?? (e.tiers ? trouver(e.tiers, false) ?? [] : [])), ...k.pieces.flatMap((i) => { const n = dossier.pieces?.find((p) => p.id === i)?.champs.fournisseur; return (n && trouver(n, false)) || []; })]);
      if (vises.size && vises.size <= 3) for (const x of vises) x.constats.push({ ex, k });
    }
  }
  for (const p of dossier.pieces ?? []) {
    const x = p.type === "facture" || p.type === "contrat" ? trouver(p.champs.fournisseur ?? (p.type === "contrat" ? p.nom : ""), false) : undefined;
    if (!x) continue;
    (p.type === "contrat" ? x.contrats : x.pieces).push(p);
    if (p.champs.siret && !x.sirets.includes(p.champs.siret)) x.sirets.push(p.champs.siret);
    if (p.champs.iban && !x.ibans.some((i) => i.iban === p.champs.iban)) x.ibans.push({ iban: p.champs.iban, piece: p });
  }
  for (const x of r) {
    for (const a of x.annees) a.habituel = mediane(a.factures.filter((f) => f.montant < 0).map((f) => -f.montant));
    const l = x.constats.filter(({ ex, k }) => aTraiter(ex, k)), graves = l.filter(({ k }) => k.gravite === "critique" || k.gravite === "majeure").length;
    const repetees = new Set(l.map(({ k }) => k.code)).size < l.length && new Set(l.map(({ ex }) => ex.id)).size > 1;
    x.risque = graves ? (graves > 1 || repetees || l.some(({ k }) => k.gravite === "critique") ? "alerte" : "attention") : l.length ? "attention" : "ok";
  }
  return r.sort((a, b) => b.total - a.total);
}
/** Hausse de plus de 5 % par an en moyenne : au-delà d'une révision de contrat ordinaire. */
export function hausseForte(f: Fiche): boolean {
  const h = hausse(f), ans = Math.max(1, +f.annees.at(-1)!.ex.debut.slice(0, 4) - +f.annees[0].ex.debut.slice(0, 4));
  return h !== null && (1 + h) ** (1 / ans) - 1 > 0.05;
}
/** Évolution du prix habituel entre le premier et le dernier exercice, à compte égal ; null si une seule année. */
export function hausse(f: Fiche): number | null {
  const compte = compteOfficiel(f.annees.at(-1)!.factures.at(-1)!.compte), l = f.annees.map((a) => mediane(a.factures.filter((x) => x.montant < 0 && compteOfficiel(x.compte) === compte).map((x) => -x.montant))).filter(Boolean);
  return l.length > 1 ? l.at(-1)! / l[0] - 1 : null;
}
