// Corrections de l'utilisateur, posées par-dessus les comptes. L'écriture du syndic n'est jamais modifiée : contrôles, indice et courriers continuent de la lire telle quelle.
import { aTraiter, type Bilan } from "./controles.ts";
import { dejaComptee } from "./doublons.ts";
import { date, euros } from "./format.ts";
import type { Correction, Dossier, Ecriture, Exercice } from "./modele.ts";
import { nomCompte } from "./plan.ts";
import { tiersDe, type Facture } from "./rapprochement.ts";

type Nom = (e: Exercice) => string;
/** L'écriture telle que le syndic l'a passée, et sa correction s'il y en a une. */
export interface Origine { ex: Exercice; e: Ecriture; c?: Correction }
export interface Proposition { cle: string; titre: string; detail: string; corrections: Correction[] }

const net = (e: Ecriture) => e.debit - e.credit;
export const cleCorrection = (c: Pick<Correction, "exerciceId" | "ecritureId">) => `${c.exerciceId}|${c.ecritureId}`;
const index = new WeakMap<Exercice, Map<string, Ecriture>>();
function trouver(ex: Exercice, id: string): Ecriture | undefined {
  let m = index.get(ex);
  if (!m) index.set(ex, (m = new Map(ex.ecritures.map((e) => [e.id, e]))));
  return m.get(id);
}

/** Une correction ne vaut que si son écriture et son exercice d'arrivée existent encore. */
export function origineDe(d: Dossier, c: Correction): Origine | null {
  const ex = d.exercices.find((e) => e.id === c.exerciceId), e = ex && trouver(ex, c.ecritureId);
  return ex && e && (!c.vers || d.exercices.some((x) => x.id === c.vers)) ? { ex, e, c } : null;
}
/** Retrouve l'écriture d'origine d'une ligne des comptes corrigés. Une écriture déplacée porte « exercice>écriture ». */
export function remonter(d: Dossier, exerciceId: string, e: Ecriture): Origine | null {
  const i = e.id.indexOf(">"), c = { exerciceId: i < 0 ? exerciceId : e.id.slice(0, i), ecritureId: i < 0 ? e.id : e.id.slice(i + 1) };
  const ex = d.exercices.find((x) => x.id === c.exerciceId), o = ex && trouver(ex, c.ecritureId);
  return ex && o ? { ex, e: o, c: d.corrections?.find((x) => cleCorrection(x) === cleCorrection(c)) } : null;
}

const appliques = new WeakMap<Dossier, Dossier>();
/** Les comptes après correction. Sans correction, le dossier lui-même. */
export function appliquer(d: Dossier): Dossier {
  const l = (d.corrections ?? []).filter((c) => c.nature !== "ignorer" && origineDe(d, c));
  if (!l.length) return d;
  let r = appliques.get(d);
  if (r) return r;
  const par = new Map(l.map((c) => [cleCorrection(c), c])), arrivees = new Map<string, Ecriture[]>();
  const restent = d.exercices.map((ex) => !l.some((c) => c.exerciceId === ex.id) ? ex.ecritures : ex.ecritures.flatMap((e) => {
    const c = par.get(cleCorrection({ exerciceId: ex.id, ecritureId: e.id }));
    if (!c) return [e];
    if (c.nature === "annuler") return [];
    const m = c.montant ?? net(e), n: Ecriture = { ...e, compte: c.compte ?? e.compte, nomCompte: c.compte ? nomCompte(c.compte) : e.nomCompte, debit: Math.max(0, m), credit: Math.max(0, -m) };
    if (!c.vers || c.vers === ex.id) return [n];
    // Le fournisseur n'est parfois écrit que sur la ligne 401, qui reste dans l'exercice de départ.
    const dette = e.tiers || !e.piece ? undefined : ex.ecritures.find((x) => x.compte.startsWith("401") && x.credit && x.piece === e.piece && x.date === e.date);
    arrivees.set(c.vers, [...(arrivees.get(c.vers) ?? []), { ...n, id: `${ex.id}>${e.id}`, tiers: e.tiers || (dette ? tiersDe(dette) : "") }]);
    return [];
  }));
  r = { ...d, exercices: d.exercices.map((ex, i) => { const ecritures = [...restent[i], ...(arrivees.get(ex.id) ?? [])]; return restent[i] === ex.ecritures && !arrivees.has(ex.id) ? ex : { ...ex, ecritures }; }) };
  appliques.set(d, r);
  return r;
}

/** Une seule correction par écriture : la nouvelle remplace l'ancienne. */
export function corriger(d: Dossier, l: Correction[]): Dossier {
  const neuves = new Set(l.map(cleCorrection));
  return { ...d, corrections: [...(d.corrections ?? []).filter((c) => !neuves.has(cleCorrection(c))), ...l] };
}
export const retirer = (d: Dossier, c: Correction): Dossier => ({ ...d, corrections: d.corrections?.filter((x) => cleCorrection(x) !== cleCorrection(c)) });

export function decrire(d: Dossier, { ex, e, c }: Origine, nom: Nom): string {
  if (!c) return "";
  if (c.nature === "annuler") return "Annulée";
  if (c.nature === "ignorer") return "Proposition écartée";
  const vers = c.vers && c.vers !== ex.id ? d.exercices.find((x) => x.id === c.vers) : undefined;
  return [vers && `Déplacée vers : ${nom(vers)}`, c.compte && c.compte !== e.compte && `Compte ${e.compte} remplacé par ${c.compte}`, c.montant !== undefined && c.montant !== net(e) && `Montant de ${euros(net(e))} corrigé en ${euros(c.montant)}`].filter(Boolean).join(". ");
}

/**
 * Corrections que les comptes suggèrent d'eux-mêmes. Rien n'est appliqué sans l'accord de l'utilisateur.
 * bilans : ceux des comptes déjà corrigés, pour ne pas proposer d'annuler les deux moitiés d'un même double.
 */
export function proposer(d: Dossier, bilans: Bilan[], nom: Nom, jour: string): Proposition[] {
  const r: Proposition[] = [], pris = new Set<string>(), tri = [...bilans].sort((x, y) => (x.ctx.ex.debut < y.ctx.ex.debut ? -1 : 1));
  const ajouter = (b: Bilan, ecritures: Ecriture[], titre: string, detail: string, motif: string, p: Pick<Correction, "nature" | "vers">) => {
    const l = ecritures.map((e) => remonter(d, b.ctx.ex.id, e));
    if (!l.length || l.some((o) => !o || o.c || pris.has(cleCorrection({ exerciceId: o.ex.id, ecritureId: o.e.id })))) return;
    const corrections = l.map((o): Correction => ({ exerciceId: o!.ex.id, ecritureId: o!.e.id, motif, le: jour, ...p }));
    corrections.forEach((c) => pris.add(cleCorrection(c)));
    r.push({ cle: cleCorrection(corrections[0]), titre, detail, corrections });
  };
  const dire = (f: Facture) => `${f.tiers || f.ecritures[0].libelle}, ${euros(-f.montant)}`, depenses = tri.map((b) => b.ctx.factures.filter((f) => f.montant < 0));
  tri.forEach((b, i) => {
    const factures = b.ctx.factures;
    for (const f of depenses[i]) for (let j = i - 1; j >= 0; j--) {
      const a = tri[j], p = dejaComptee(depenses[j], f);
      if (!p) continue;
      // Une charge provisionnée puis contre-passée revient pour le même montant : elle n'est comptée qu'une fois.
      if (!factures.some((x) => x.montant === -f.montant && x.tiers === f.tiers)) ajouter(b, f.ecritures, `Annuler dans ${nom(b.ctx.ex)} : ${dire(f)}`, `Facture déjà comptée dans ${nom(a.ctx.ex)}, le ${date(p.date)}${p.piece ? `, pièce ${p.piece}` : ""}.`, `Déjà comptée dans ${nom(a.ctx.ex)}`, { nature: "annuler" });
      break;
    }
    const ouverts = b.constats.filter((k) => aTraiter(b.ctx.ex, k));
    for (const k of ouverts) if (k.code === "C07" && k.gravite === "critique") {
      const f = factures.find((x) => `C07:${x.id}` === k.id);
      if (f) ajouter(b, f.ecritures, `Annuler dans ${nom(b.ctx.ex)} : ${dire(f)}`, k.detail, "Comptée deux fois dans le même exercice", { nature: "annuler" });
    }
    for (const k of ouverts) if (k.code === "C04") {
      const annees = new Set(k.ecritures[0].libelle.match(/(?<!\d)20[12]\d(?!\d)/g)), an = [...annees][0];
      // À cheval sur deux ans, plusieurs exercices peuvent convenir : on ne devine pas.
      const cibles = d.exercices.filter((e) => e.ecritures.length && (e.debut.startsWith(an) || e.fin.startsWith(an)));
      if (annees.size === 1 && cibles.length === 1) ajouter(b, k.ecritures, `Déplacer vers ${nom(cibles[0])} : ${tiersDe(k.ecritures[0])}, ${euros(net(k.ecritures[0]))}`, `Comptée dans ${nom(b.ctx.ex)}, mais son libellé dit « ${k.ecritures[0].libelle} ».`, `Dépense de ${an}`, { nature: "modifier", vers: cibles[0].id });
    }
  });
  return r;
}
