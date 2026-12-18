// Le moteur de contrôle. Chaque contrôle dit ce qu'il vérifie, sur quel texte il s'appuie et ce qui lui manque pour conclure.
import { appelsParCoproprietaire, decoupees, dejaComptee, doublons, retouchees, memeTiers, numerosAbsents, piecesDivergentes, surDeuxComptes, trous } from "./doublons.ts";
import { date, ecart, euros, jours, plusJours, pluriel, pourcent, sansAccent } from "./format.ts";
import type { Dossier, Ecriture, Exercice, Mouvement, Piece, Reponse } from "./modele.ts";
import { associer, ecrireIban, memeFournisseur } from "./pieces.ts";
import { compteOfficiel, estCharge, estCourante, estTresorerie, nomCompte, PLAN, posteDe } from "./plan.ts";
import { apparier, cleTiers, estANouveau, facturesDe, interverti, mots, ressemblance, tiersDe, unitesTresorerie, type Appariement, type Facture } from "./rapprochement.ts";

export type Gravite = "critique" | "majeure" | "mineure" | "info";
export const GRAVITES: [Gravite, string][] = [["critique", "Critique"], ["majeure", "Importante"], ["mineure", "Mineure"], ["info", "À savoir"]];
export type Famille = "comptabilite" | "banque" | "charges" | "syndic" | "travaux" | "coproprietaires" | "gouvernance" | "fournisseurs";
export const FAMILLES: [Famille, string][] = [
  ["comptabilite", "Tenue des comptes"], ["banque", "Banque"], ["charges", "Charges et budget"], ["fournisseurs", "Fournisseurs et pièces"], ["syndic", "Honoraires du syndic"],
  ["travaux", "Fonds de travaux"], ["coproprietaires", "Copropriétaires"], ["gouvernance", "Obligations légales"],
];

interface Brut {
  /** Ce qui identifie ce constat parmi ceux du même contrôle, pour retrouver son suivi après un nouvel import. */
  cle: string; titre: string; detail: string; action: string; gravite: Gravite;
  /** Somme en jeu, en centimes. */
  enjeu?: number; ecritures?: Ecriture[]; banque?: Mouvement[]; poste?: string;
  /** Simple conséquence d'autres anomalies déjà signalées : ne compte pas une seconde fois dans l'indice. */
  decoule?: boolean;
  /** Degré de certitude propre à ce constat, sur 100. Sinon, celui du contrôle (confiance.ts). */
  confiance?: number; pieces?: string[];
}
export interface Constat extends Brut { id: string; code: string; famille: Famille; refs: string[]; ecritures: Ecriture[]; banque: Mouvement[]; /** Documents à l'appui. */ pieces: string[] }
export interface Controle {
  code: string; famille: Famille; nom: string; refs: string[];
  /** Donnée manquante qui empêche de conclure. */
  manque?: (c: Contexte) => string | false;
  executer: (c: Contexte) => Brut[];
}
export interface Poste {
  compte: string; nom: string; ecritures: Ecriture[]; factures: Facture[]; realise: number; budget: number | null; precedent: number | null;
  /** Part des factures retrouvée sur les relevés ; null sans relevé. */
  vuEnBanque: number | null; constats: Constat[]; etat: "ok" | "attention" | "alerte" | "vide";
}
export interface Contexte {
  dossier: Dossier; ex: Exercice; avant: Exercice | null; ecritures: Ecriture[]; charges: Ecriture[]; factures: Facture[];
  partieDouble: boolean; tresorerie: boolean; rapprochement: Appariement | null; trace: Appariement | null;
  /** Documents de la copropriété, et justificatifs reliés à chaque facture. */
  docs: Piece[]; justificatifs: Map<string, Piece[]>;
  budgetCourant: number; solde: (prefixe: string) => number;
}
export interface Bilan {
  ctx: Contexte; constats: Constat[]; postes: Poste[];
  controles: { controle: Controle; etat: "ok" | "constat" | "impossible"; manque: string; nombre: number }[];
  enjeu: number;
}

const net = (e: Ecriture) => e.debit - e.credit;
const total = (l: Ecriture[]) => l.reduce((s, e) => s + net(e), 0);
const parCle = <T,>(l: T[], f: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of l) { const k = f(x); if (k) m.set(k, [...(m.get(k) ?? []), x]); } return m; };
const mediane = (l: number[]) => { const t = [...l].sort((a, b) => a - b), n = t.length >> 1; return t.length % 2 ? t[n] : (t[n - 1] + t[n]) / 2; };
const dit = (e: { libelle: string; tiers?: string }, r: RegExp) => r.test(sansAccent(`${e.tiers ?? ""} ${e.libelle}`));
const estSyndic = (c: Contexte, texte: string) => Boolean(c.dossier.copro.syndic) && ressemblance(c.dossier.copro.syndic, texte) >= 0.5;
const decrire = (f: Facture) => `${f.tiers || f.ecritures[0].libelle || "Sans libellé"}${f.piece ? `, pièce ${f.piece}` : ""}, du ${date(f.date)}`;

/* ---- données manquantes */
const sansEcritures = (c: Contexte) => !c.ecritures.length && "Importez le grand livre ou le relevé des dépenses.";
const sansPartieDouble = (c: Contexte) => sansEcritures(c) || (!c.partieDouble && "Il faut le grand livre complet, avec les comptes de tiers et de banque.");
const sansBanque = (c: Contexte) => !c.ex.mouvements.length && "Importez les relevés de banque.";
const sansCroisement = (c: Contexte) => sansEcritures(c) || sansBanque(c);
const sansBudget = (c: Contexte) => !c.budgetCourant && "Importez le budget prévisionnel voté.";
const sansAvant = (c: Contexte) => sansEcritures(c) || (!c.avant?.ecritures.length && !c.ex.budget.some((b) => b.precedent) && "Ajoutez les comptes de l'exercice précédent.");
const sansCopro = (c: Contexte) => !c.ex.coproprietaires.length && "Importez la liste des copropriétaires.";

/** Une pièce vue sur une seule ligne ne prouve rien : l'autre moitié porte souvent un autre numéro. */
const piecesFausses = (c: Contexte) => [...parCle(c.ecritures, (e) => (e.piece ? `${e.piece}|${e.date}` : ""))].filter(([, l]) => l.length > 1 && total(l) !== 0 && new Set(l.map((x) => x.compte[0])).size > 1);
/** Comptes dont le solde passe tel quel d'un exercice au suivant. Les comptes 12 et 45 bougent avec la répartition des charges. */
const REPORTES: [string, string][] = [["5", "Banque et placements"], ["40", "Fournisseurs"], ["103", "Avances"], ["105", "Fonds de travaux"]];
const DELAI_PAIEMENT = 60;
const anterieurs = (c: Contexte) => c.dossier.exercices.filter((e) => e.fin < c.ex.debut && e.ecritures.length);
const sansPieces = (c: Contexte) => !c.docs.some((p) => p.type === "facture" && p.exerciceId === c.ex.id) && "Déposez les factures de cet exercice, page Documents.";
const nomPiece = (p: Piece) => `${p.champs.fournisseur ?? p.nom}${p.champs.numero ? `, facture ${p.champs.numero}` : ""}`;
const estCheque = (e: Ecriture) => /\bche?q(ue)?s?\b/.test(sansAccent(`${e.libelle} ${e.piece}`));
const memeNom = (a: string, b: string) => cleTiers(a) === cleTiers(b) || ressemblance(a, b) >= 0.5;

const compteFournisseurs = (c: Contexte) => c.ecritures.filter((e) => e.compte.startsWith("401") && !estANouveau(e));

export const CONTROLES: Controle[] = [
  /* ================= Tenue des comptes */
  {
    code: "C01", famille: "comptabilite", nom: "Le total des débits est égal au total des crédits", refs: ["A05-1", "A05-2"], manque: sansPartieDouble,
    executer: (c) => {
      const e = total(c.ecritures);
      // Quand les pièces déséquilibrées (C02) expliquent tout l'écart, c'est le même fait.
      const pieces = piecesFausses(c).reduce((s, [, l]) => s + total(l), 0);
      return e ? [{ cle: "balance", decoule: pieces === e, gravite: "critique", enjeu: Math.abs(e), titre: `La comptabilité est déséquilibrée de ${euros(Math.abs(e))}`,
        detail: `Débits : ${euros(c.ecritures.reduce((s, x) => s + x.debit, 0))}. Crédits : ${euros(c.ecritures.reduce((s, x) => s + x.credit, 0))}. En partie double, ces totaux sont toujours égaux. Vérifiez d'abord que le fichier importé contient tous les comptes.`,
        action: "Demandez la balance générale et le grand livre complets, puis l'origine de l'écart." }] : [];
    },
  },
  {
    code: "C02", famille: "comptabilite", nom: "Chaque pièce est équilibrée", refs: ["A05-1"], manque: sansPartieDouble,
    executer: (c) => piecesFausses(c).map(([cle, l]) => ({ cle, gravite: "majeure" as const, enjeu: Math.abs(total(l)), ecritures: l, titre: `Écriture déséquilibrée : pièce ${l[0].piece}`,
      detail: `Il y a ${euros(Math.abs(total(l)))} d'écart entre le débit et le crédit de cette écriture.`, action: "Demandez la pièce et l'écriture corrigée. Une erreur s'annule par une écriture contraire, jamais par un effacement." })),
  },
  {
    code: "C03", famille: "comptabilite", nom: "Les écritures appartiennent à l'exercice", refs: ["D05-2", "D05-5"], manque: sansEcritures,
    executer: (c) => {
      const l = c.ecritures.filter((e) => e.date < c.ex.debut || e.date > c.ex.fin);
      return l.length ? [{ cle: "dates", gravite: "majeure", ecritures: l, enjeu: l.filter((e) => estCharge(e.compte)).reduce((s, e) => s + Math.abs(net(e)), 0), titre: `${pluriel(l.length, "écriture")} hors de l'exercice`,
        detail: `L'exercice va du ${date(c.ex.debut)} au ${date(c.ex.fin)}. Les charges et les produits se rattachent à l'exercice qu'ils concernent.`, action: "Demandez le rattachement au bon exercice, ou la raison de cette date." }] : [];
    },
  },
  {
    code: "C04", famille: "comptabilite", nom: "Les factures se rapportent à l'exercice", refs: ["D05-2", "L65-14-3"], manque: sansEcritures,
    executer: (c) => {
      const a = [c.ex.debut, c.ex.fin].map((d) => +d.slice(0, 4));
      return c.charges.filter((e) => net(e) > 0 && e.date >= c.ex.debut && e.date <= c.ex.fin).flatMap((e) => {
        const annees = (e.libelle.match(/(?<!\d)20[12]\d(?!\d)/g) ?? []).map(Number);
        if (!annees.length || annees.some((x) => a.includes(x))) return [];
        return [{ cle: e.id, gravite: "mineure" as const, enjeu: net(e), ecritures: [e], poste: posteDe(e.compte), titre: `Dépense de ${annees.join(" et ")} comptée sur cet exercice : ${tiersDe(e) || e.libelle}`,
          detail: `Le libellé mentionne ${annees.join(" et ")}. Une charge se rattache à l'exercice où le service a été rendu, même si la facture arrive plus tard (compte 408).`, action: "Vérifiez la période sur la facture. Contrôlez qu'elle n'a pas déjà été comptée l'année précédente." }];
      });
    },
  },
  {
    code: "C05", famille: "comptabilite", nom: "Les comptes utilisés existent dans la nomenclature", refs: ["A05-7", "A05-8"], manque: sansEcritures,
    executer: (c) => [...parCle(c.ecritures.filter((e) => compteOfficiel(e.compte).length < 2 || (PLAN[e.compte.slice(0, 2)] && /^[67]/.test(e.compte) && compteOfficiel(e.compte).length === 2 && !/^(65|68|78)/.test(e.compte) && /^\d{2}[1-9]/.test(e.compte))), (e) => e.compte)].map(([compte, l]) => ({
      cle: compte, gravite: "mineure" as const, ecritures: l, titre: `Compte ${compte} hors nomenclature`, detail: `${l[0].nomCompte || "Ce compte"} ne correspond à aucun compte prévu pour les copropriétés. Ces comptes sont les seuls que le syndic peut utiliser.`,
      action: "Demandez le compte officiel auquel rattacher ces écritures." })),
  },
  {
    code: "C06", famille: "comptabilite", nom: "Chaque dépense a une pièce justificative", refs: ["A05-4", "D05-6", "L65-18-1"],
    manque: (c) => sansEcritures(c) || (!c.charges.some((e) => e.piece) && "Les écritures importées n'indiquent aucun numéro de pièce."),
    executer: (c) => c.factures.filter((f) => !f.piece && f.montant < 0).map((f) => ({
      cle: f.id, gravite: -f.montant >= 15000 ? "majeure" as const : "mineure" as const, enjeu: -f.montant, ecritures: f.ecritures, poste: posteDe(f.compte), titre: `Dépense sans pièce : ${tiersDe(f.ecritures[0]) || f.ecritures[0].libelle}, ${euros(-f.montant)}`,
      detail: "Aucun numéro de pièce n'est indiqué. Le libellé d'une écriture doit permettre de retrouver la facture qui la justifie.", action: "Demandez la facture. Vérifiez le nom de la copropriété, la date et le travail effectué." })),
  },
  {
    code: "C07", famille: "comptabilite", nom: "Aucune facture n'est comptée deux fois", refs: ["D05-3", "D05-6"], manque: sansEcritures,
    executer: (c) => {
      const payees = (f: Facture) => c.trace?.parEcriture.has(f.id);
      return [
        ...doublons(c.factures).map(({ f, p, raison, delai }) => {
          const deux = payees(f) && payees(p), sur = deux || raison === "piece";
          return { cle: f.id, confiance: raison === "piece" ? (deux ? 97 : 85) : raison === "objet" ? (deux ? 82 : 65) : 50, gravite: sur ? "critique" as const : delai > 45 && !/\d/.test(f.ecritures[0].libelle) ? "mineure" as const : "majeure" as const, enjeu: -f.montant, ecritures: [...p.ecritures, ...f.ecritures],
            banque: [p, f].flatMap((x) => c.trace?.parEcriture.get(x.id)?.banque ?? []), poste: posteDe(f.compte),
            titre: `${deux ? "Facture comptée et payée deux fois" : "Facture probablement comptée deux fois"} : ${f.tiers || f.ecritures[0].libelle}, ${euros(-f.montant)}`,
            detail: `${raison === "piece" ? (p.piece === f.piece ? `La pièce ${f.piece} apparaît deux fois` : `Les pièces ${p.piece} et ${f.piece} semblent être la même facture`) : "Le même montant et le même objet reviennent"}, le ${date(p.date)} et le ${date(f.date)}.${cleTiers(p.tiers) !== cleTiers(f.tiers) ? ` Le fournisseur est écrit « ${p.tiers} » puis « ${f.tiers} ».` : ""}${deux ? " Les deux paiements figurent sur les relevés de banque." : c.trace ? " Un seul paiement, ou aucun, a été retrouvé en banque." : ""}`,
            action: deux ? "Demandez le remboursement au fournisseur ou un avoir, et l'annulation de la seconde écriture." : "Demandez les deux factures. S'il n'y en a qu'une, faites annuler la seconde écriture." };
        }),
        ...surDeuxComptes(c.factures, c.ecritures).map((f) => ({ cle: `${f.id}-comptes`, gravite: "majeure" as const, enjeu: f.ecritures[1].debit, ecritures: f.ecritures, poste: posteDe(f.ecritures[1].compte),
          titre: `Facture inscrite sur deux comptes : ${f.tiers}, ${euros(f.ecritures[1].debit)}`, detail: `La pièce ${f.piece} est passée le même jour, pour le même montant, aux comptes ${f.ecritures[0].compte} et ${f.ecritures[1].compte}. Le fournisseur est crédité deux fois.`, action: "Demandez la facture. Si son total est de " + euros(f.ecritures[1].debit) + ", faites annuler une des deux écritures." })),
      ];
    },
  },
  {
    code: "C08", famille: "comptabilite", nom: "Les libellés permettent d'identifier les opérations", refs: ["A05-4"], manque: sansEcritures,
    executer: (c) => {
      const l = c.charges.filter((e) => !/[a-z]{3}/i.test(e.libelle) || /^(divers|depense|facture|achat|reglement|od|regul(arisation)?)\.?$/.test(sansAccent(e.libelle)));
      return l.length ? [{ cle: "libelles", gravite: "mineure", ecritures: l, enjeu: l.reduce((s, e) => s + Math.abs(net(e)), 0), titre: `${pluriel(l.length, "dépense")} au libellé trop vague`, detail: "Le libellé doit permettre d'identifier la pièce justificative : date et numéro de facture, objet.", action: "Demandez le détail et les factures correspondantes." }] : [];
    },
  },
  {
    code: "C09", famille: "comptabilite", nom: "Les comptes d'attente sont soldés à la clôture", refs: ["A05-10"], manque: sansPartieDouble,
    executer: (c) => [...parCle(c.ecritures.filter((e) => e.compte.startsWith("47")), (e) => e.compte)].flatMap(([compte, l]) => total(l) ? [{
      cle: compte, gravite: "majeure" as const, enjeu: Math.abs(total(l)), ecritures: l, titre: `Compte d'attente ${compte} non soldé : ${euros(Math.abs(total(l)))}`,
      detail: "Le compte 47 doit être soldé à la fin de l'exercice ou, à défaut, justifié ligne à ligne.", action: "Demandez la justification de chaque ligne et son affectation définitive." }] : []),
  },
  {
    code: "C10", famille: "comptabilite", nom: "Les soldes des comptes ont un sens normal", refs: ["A05-9", "A05-10"], manque: sansPartieDouble,
    executer: (c) => {
      const r: Brut[] = [], reports = c.ecritures.filter((e) => e.compte.startsWith("401") && estANouveau(e));
      for (const [cle, l] of parCle(c.ecritures.filter((e) => e.compte.startsWith("401")), (e) => `${e.compte}|${cleTiers(tiersDe(e))}`)) {
        // Sans à-nouveaux détaillés, un fournisseur payé pour l'année précédente paraît débiteur.
        const s = total(l), report = reports.some((e) => !l.includes(e) && net(e) === -s);
        if (s > 0 && !report) r.push({ cle, gravite: "majeure", enjeu: s, ecritures: l, titre: `Fournisseur payé plus que ses factures : ${tiersDe(l[0]) || l[0].nomCompte || cle}`, detail: `Le compte montre ${euros(s)} versés en trop, ou une facture qui n'a pas été enregistrée.`, action: "Demandez le relevé de compte du fournisseur, puis la facture manquante ou le remboursement." });
      }
      for (const [compte, l] of parCle(c.charges, (e) => e.compte)) {
        const s = total(l);
        if (s < 0) r.push({ cle: compte, gravite: "mineure", enjeu: -s, ecritures: l, poste: posteDe(compte), titre: `Charge négative : ${nomCompte(compte)}`, detail: `Le compte ${compte} finit l'année à ${euros(s)}. Un avoir ou une erreur d'affectation peut l'expliquer.`, action: "Demandez l'origine du crédit." });
      }
      return r;
    },
  },
  {
    code: "C11", famille: "comptabilite", nom: "Chaque paiement correspond à une facture", refs: ["D05-6", "L65-14-3"], manque: sansPartieDouble,
    executer: (c) => {
      const reports = c.ecritures.filter((x) => x.compte.startsWith("401") && x.credit && estANouveau(x)), parTiers = parCle(compteFournisseurs(c), (x) => cleTiers(tiersDe(x)));
      const l = compteFournisseurs(c), libres = new Map<string, number>();
      for (const e of l) if (e.credit) { const k = `${e.credit}|${cleTiers(tiersDe(e))}`; libres.set(k, (libres.get(k) ?? 0) + 1); }
      const seuls = l.filter((e) => {
        if (!e.debit || e.credit) return false;
        const k = `${e.debit}|${cleTiers(tiersDe(e))}`, n = libres.get(k) ?? 0;
        if (n) { libres.set(k, n - 1); return false; }
        return true;
      });
      return seuls.flatMap((e) => {
        // Règlement groupé de plusieurs factures, ou dette reprise de l'exercice précédent.
        const memes = parTiers.get(cleTiers(tiersDe(e))) ?? [];
        if (memes.filter((x) => x.credit).length > 1 && total(memes) <= 0) return [];
        if (reports.some((x) => x.credit >= e.debit)) return [];
        return [{ cle: e.id, gravite: "majeure" as const, enjeu: e.debit, ecritures: [e], titre: `Paiement sans facture : ${tiersDe(e) || e.libelle}, ${euros(e.debit)}`, detail: "Ce règlement ne correspond à aucune facture enregistrée au compte du fournisseur.", action: "Demandez la facture et le justificatif du paiement." }];
      });
    },
  },
  {
    code: "C12", famille: "comptabilite", nom: "Les soldes repris sont ceux de la clôture précédente", refs: ["A05-10", "D05-8"],
    manque: (c) => sansPartieDouble(c) || (!c.avant?.ecritures.some(estANouveau) && "Importez le grand livre complet de l'exercice précédent, avec ses à-nouveaux.") || (!c.ecritures.some(estANouveau) && "Le grand livre importé ne contient pas les à-nouveaux."),
    executer: (c) => REPORTES.flatMap(([p, nom]) => {
      const reprises = c.ecritures.filter((e) => e.compte.startsWith(p) && estANouveau(e)), repris = total(reprises), clos = total(c.avant!.ecritures.filter((e) => e.compte.startsWith(p))), e = Math.abs(repris - clos);
      return e ? [{ cle: p, gravite: p === "40" ? "majeure" as const : "critique" as const, enjeu: e, ecritures: reprises, titre: `${nom} : ${euros(e)} d'écart entre les deux exercices`,
        detail: `Solde à la clôture précédente : ${euros(clos)}. Solde repris à l'ouverture : ${euros(repris)}. Les deux doivent être égaux.`, action: "Demandez l'écriture qui explique l'écart. Des comptes approuvés ne se modifient pas après coup." }] : [];
    }),
  },
  {
    code: "C13", famille: "comptabilite", nom: "Un numéro de facture n'a qu'un seul montant", refs: ["A05-4", "D05-6"], manque: sansEcritures,
    executer: (c) => piecesDivergentes(c.factures).map(([p, f]) => ({ cle: f.id, gravite: "majeure" as const, enjeu: Math.min(-p.montant, -f.montant), ecritures: [...p.ecritures, ...f.ecritures], poste: posteDe(f.compte),
      titre: `Même facture, deux montants : ${f.tiers}, pièce ${f.piece}`, detail: `${euros(-p.montant)} le ${date(p.date)}, puis ${euros(-f.montant)} le ${date(f.date)}. Une facture corrigée a peut-être été ajoutée sans annuler la première.`, action: "Demandez la facture. Faites annuler l'écriture qui ne lui correspond pas." })),
  },
  {
    code: "C14", famille: "comptabilite", nom: "Chaque facture enregistrée a été payée", refs: ["L65-14-3", "L65-18"], manque: sansPartieDouble,
    executer: (c) => [...parCle(c.ecritures.filter((e) => e.compte.startsWith("401")), (e) => cleTiers(tiersDe(e)))].flatMap(([, l]) => {
      if (total(l) >= 0) return [];
      const payes = l.filter((e) => e.debit && !e.credit).sort((a, b) => (a.date < b.date ? -1 : 1));
      const retirer = (e: Ecriture, test: (p: Ecriture) => boolean) => { const i = payes.findIndex((p) => p.debit === e.credit && test(p)); if (i >= 0) payes.splice(i, 1); return i < 0; };
      // Le règlement porte souvent le numéro de la facture ; sinon, le premier règlement du même montant qui la suit.
      const dues = l.filter((e) => e.credit && !estANouveau(e)).sort((a, b) => (a.date < b.date ? -1 : 1)).filter((e) => retirer(e, (p) => Boolean(e.piece) && p.piece === e.piece)).filter((e) => retirer(e, (p) => p.date >= e.date)).filter((e) => retirer(e, () => true));
      // Un règlement groupé solde les factures les plus anciennes.
      let reste = payes.reduce((s, e) => s + e.debit, 0);
      return dues.flatMap((e) => {
        if (reste >= e.credit) { reste -= e.credit; return []; }
        if (jours(e.date, c.ex.fin) <= DELAI_PAIEMENT) return [];
        const f = c.factures.find((x) => x.piece === e.piece && x.date === e.date && memeNom(x.tiers, tiersDe(e)));
        return [{ cle: e.id, gravite: "mineure" as const, enjeu: e.credit, ecritures: f?.ecritures ?? [e], poste: f && posteDe(f.compte), titre: `Facture jamais payée : ${tiersDe(e) || e.libelle}, ${euros(e.credit)}`,
          detail: `Enregistrée le ${date(e.date)}, elle n'a aucun règlement au ${date(c.ex.fin)}. Soit le paiement n'a pas été écrit, soit la facture est en double, contestée ou oubliée.`, action: "Demandez le relevé de compte du fournisseur : il dira si cette facture existe et si elle reste due." }];
      });
    }),
  },
  {
    code: "C15", famille: "comptabilite", nom: "Chaque copropriétaire a reçu tous les appels de fonds, une seule fois", refs: ["L65-14-1", "D67-35", "D05-7"],
    manque: (c) => sansPartieDouble(c) || (!appelsParCoproprietaire(c.ecritures) && "Il faut le grand livre avec un compte 450 détaillé par copropriétaire."),
    executer: (c) => appelsParCoproprietaire(c.ecritures)!.flatMap((a): Brut[] => [
      ...(a.manquants.length ? [{ cle: `${a.nom}-manque`, gravite: "majeure" as const, enjeu: a.montant * a.manquants.length, titre: `${pluriel(a.manquants.length, "appel de fonds absent", "appels de fonds absents")} : ${a.nom}`, detail: `Aucun appel en ${a.manquants.map((m) => `${m.slice(5)}/${m.slice(0, 4)}`).join(", ")}, alors que les autres copropriétaires en ont reçu un. Une vente du lot peut l'expliquer.`, action: "Demandez l'écriture manquante ou la date de la vente." }] : []),
      ...(a.doubles.length ? [{ cle: `${a.nom}-double`, gravite: "majeure" as const, enjeu: a.doubles.reduce((s, e) => s + e.debit, 0), ecritures: a.doubles, titre: `Appel de fonds compté deux fois : ${a.nom}`, detail: `${euros(a.doubles.reduce((s, e) => s + e.debit, 0))} appelés en double, le ${date(a.doubles[0].date)}.`, action: "Faites annuler l'écriture en trop et corriger le solde du copropriétaire." }] : []),
    ]),
  },
  {
    code: "C16", famille: "comptabilite", nom: "La numérotation des pièces est continue", refs: ["A05-2", "A05-5"], manque: sansEcritures,
    executer: (c) => numerosAbsents(c.factures).map(({ prefixe, absents }) => ({ cle: prefixe || "suite", gravite: absents.length > 3 ? "majeure" as const : "mineure" as const, titre: `${pluriel(absents.length, "numéro de pièce absent", "numéros de pièce absents")} dans la suite des factures`,
      detail: `Absents : ${absents.slice(0, 20).join(", ")}${absents.length > 20 ? "…" : ""}. Une pièce a pu être annulée, supprimée ou jamais enregistrée.`, action: "Demandez à quoi correspond chaque numéro absent." })),
  },
  {
    code: "C17", famille: "comptabilite", nom: "Aucune facture n'est comptée sur deux exercices", refs: ["D05-2", "D05-3"], manque: (c) => sansEcritures(c) || (!anterieurs(c).length && "Ajoutez les comptes de l'exercice précédent."),
    executer: (c) => {
      const avant = anterieurs(c).flatMap((e) => facturesDe(e.ecritures.filter((x) => !estANouveau(x)))).filter((f) => f.montant < 0);
      return c.factures.filter((f) => f.montant < 0).flatMap((f) => {
        const p = dejaComptee(avant, f);
        return p ? [{ cle: f.id, gravite: "critique" as const, enjeu: -f.montant, ecritures: f.ecritures, poste: posteDe(f.compte), titre: `Facture déjà comptée un exercice précédent : ${f.tiers}, ${euros(-f.montant)}`, detail: `Elle figurait dans les comptes le ${date(p.date)}${p.piece ? `, pièce ${p.piece}` : ""}. Elle revient le ${date(f.date)}${f.piece ? `, pièce ${f.piece}` : ""}.`, action: "Faites annuler la seconde écriture. Les copropriétaires l'ont déjà payée avec les comptes précédents." }] : [];
      });
    },
  },

  /* ================= Banque */
  {
    code: "B01", famille: "banque", nom: "Chaque mouvement bancaire figure en comptabilité", refs: ["L65-14-3", "A05-2", "L65-18"], manque: sansCroisement,
    executer: (c) => {
      const liste = c.rapprochement!.banqueSeule;
      // Sans le compte 512, les encaissements ne peuvent pas être pointés.
      return liste.filter((m) => c.tresorerie || m.montant < 0).map((m) => {
        const syndic = m.montant < 0 && estSyndic(c, m.libelle);
        const interne = /virement interne|vir interne|fonds de travaux|livret/.test(sansAccent(m.libelle));
        return {
          cle: m.id, banque: [m], enjeu: Math.abs(m.montant), gravite: interne ? "mineure" as const : syndic || m.montant <= -100000 ? "critique" as const : Math.abs(m.montant) >= 10000 ? "majeure" as const : "mineure" as const,
          titre: `${m.montant < 0 ? (syndic ? "Virement au syndic absent des comptes" : "Sortie d'argent absente des comptes") : "Encaissement absent des comptes"} : ${euros(Math.abs(m.montant))}`,
          detail: `Le relevé montre « ${m.libelle} » le ${date(m.date)}. Aucune écriture ne correspond.`,
          action: m.montant < 0 ? "Demandez la facture et l'écriture. Sans justificatif, demandez la restitution de la somme." : "Demandez à quel copropriétaire ou à quel tiers cette somme a été créditée.",
        };
      });
    },
  },
  {
    code: "B02", famille: "banque", nom: "Chaque écriture de banque figure sur un relevé", refs: ["A05-4", "L65-18"],
    manque: (c) => sansCroisement(c) || (!c.tresorerie && "Il faut le grand livre avec les comptes de banque (512)."),
    executer: (c) => {
      const fins = new Map<string, string>(), debuts = new Map<string, string>();
      for (const m of c.ex.mouvements) { if (m.date > (fins.get(m.compteId) ?? "")) fins.set(m.compteId, m.date); if (m.date < (debuts.get(m.compteId) ?? "9")) debuts.set(m.compteId, m.date); }
      return c.rapprochement!.unitesSeules.flatMap((u) => {
        const e = u.ecritures[0], compte = u.comptes?.find((i) => fins.has(i)) ?? (u.comptes ? undefined : [...fins.keys()][0]);
        if (!compte) return [];
        // En fin de relevé, un chèque non encore débité est normal.
        const enCours = jours(e.date, fins.get(compte)!) < 20, precede = e.date < debuts.get(compte)! && jours(e.date, debuts.get(compte)!) > 10;
        if (precede) return [];
        const f = c.factures.find((x) => x.montant === u.montant && ((x.piece && x.piece === e.piece) || cleTiers(x.tiers) === cleTiers(tiersDe(e))));
        return [{ cle: e.id, ecritures: [e], poste: f && posteDe(f.compte), enjeu: Math.abs(u.montant), gravite: enCours ? "info" as const : "critique" as const,
          titre: `${u.montant < 0 ? (estCheque(e) ? "Chèque jamais débité, " : "Paiement ") : "Encaissement "}introuvable en banque : ${tiersDe(e) || e.libelle}, ${euros(Math.abs(u.montant))}`,
          detail: enCours ? `L'écriture du ${date(e.date)} est proche de la fin du relevé. Le mouvement passera sans doute le mois suivant.` : `La comptabilité enregistre ce mouvement le ${date(e.date)}. Aucun relevé importé ne le montre.`,
          action: enCours ? "Vérifiez le relevé du mois suivant." : "Demandez la preuve du paiement et l'état de rapprochement bancaire." }];
      });
    },
  },
  {
    code: "B03", famille: "banque", nom: "Les montants de la banque et des comptes sont identiques", refs: ["A05-5", "L65-14-3"], manque: sansCroisement,
    executer: (c) => c.rapprochement!.liens.filter((l) => l.ecart && l.type !== "exact").map((l) => {
      const e = l.unites[0].ecritures[0], compta = l.unites.reduce((s, u) => s + u.montant, 0), banque = l.banque.reduce((s, b) => s + b.montant, 0);
      return { cle: l.banque[0].id, ecritures: l.unites.flatMap((u) => u.ecritures), banque: l.banque, enjeu: Math.abs(l.ecart), gravite: "majeure" as const, poste: estCharge(e.compte) ? posteDe(e.compte) : undefined,
        titre: `Montant différent en banque : ${tiersDe(e) || e.libelle}, écart de ${euros(Math.abs(l.ecart))}`,
        detail: `Les comptes indiquent ${euros(Math.abs(compta))} et la banque ${euros(Math.abs(banque))}.${interverti(compta, banque) ? " Les chiffres sont les mêmes dans un autre ordre : c'est sans doute une erreur de saisie." : ""}`,
        action: "Comparez avec la facture, puis demandez la correction du montant erroné." };
    }),
  },
  {
    code: "B04", famille: "banque", nom: "Les paiements passent en banque dans un délai normal", refs: ["L65-18"], manque: sansCroisement,
    executer: (c) => {
      const l = c.rapprochement!.liens.filter((x) => x.type !== "manuel" && (x.delai > c.ex.parametres.delaiBanque || x.delai < -10) && c.tresorerie);
      return l.length ? [{ cle: "delais", gravite: "mineure", ecritures: l.flatMap((x) => x.unites.flatMap((u) => u.ecritures)), banque: l.flatMap((x) => x.banque), titre: `${pluriel(l.length, "mouvement passé", "mouvements passés")} en banque à une date anormale`, detail: `L'écart dépasse ${c.ex.parametres.delaiBanque} jours, ou la banque précède l'écriture de plus de 10 jours.`, action: "Demandez la date réelle du paiement. Un chèque gardé longtemps peut masquer un manque de trésorerie." }] : [];
    },
  },
  {
    code: "B05", famille: "banque", nom: "Le solde comptable est égal au solde du relevé", refs: ["L65-14-3", "L65-18", "D05-8"],
    manque: (c) => sansPartieDouble(c) || (!c.ex.comptesBancaires.some((b) => b.cloture !== null) && "Indiquez le solde de clôture de chaque relevé, page Documents."),
    executer: (c) => c.ex.comptesBancaires.flatMap((b) => {
      const l = c.ecritures.filter((e) => e.compte.startsWith(b.compte));
      if (b.cloture === null || !b.compte || !l.length) return [];
      const compta = total(l), e = compta - b.cloture;
      if (!e) return [];
      const u = c.rapprochement, duCompte = (x: string[] | null) => !x || x.includes(b.id);
      const explique = u ? u.unitesSeules.filter((x) => duCompte(x.comptes)).reduce((s, x) => s + x.montant, 0) - u.banqueSeule.filter((m) => m.compteId === b.id).reduce((s, m) => s + m.montant, 0) - u.liens.filter((x) => x.banque[0]?.compteId === b.id).reduce((s, x) => s + x.ecart, 0) : 0;
      const reste = e - explique;
      return [{ cle: b.id, decoule: !reste, gravite: reste ? "critique" as const : "majeure" as const, enjeu: Math.abs(reste || e), titre: `${b.nom} : ${euros(Math.abs(e))} d'écart avec la banque à la clôture`,
        detail: `Solde comptable : ${euros(compta)}. Solde du relevé : ${euros(b.cloture)}. ${reste ? `Les mouvements non rapprochés expliquent ${euros(explique)} ; il reste ${euros(reste)} sans explication.` : "Les mouvements non rapprochés expliquent tout l'écart."}`,
        action: "Demandez l'état de rapprochement bancaire signé à la date de clôture." }];
    }),
  },
  {
    code: "B06", famille: "banque", nom: "Les relevés sont complets et sans trou", refs: ["L65-18", "D19-3"], manque: sansBanque,
    executer: (c) => c.ex.comptesBancaires.flatMap((b) => {
      const l = c.ex.mouvements.filter((m) => m.compteId === b.id), r: Brut[] = [];
      if (!l.length) return r;
      if (b.ouverture !== null && b.cloture !== null) {
        const e = b.cloture - b.ouverture - l.reduce((s, m) => s + m.montant, 0);
        if (e) r.push({ cle: `${b.id}-solde`, gravite: "majeure", enjeu: Math.abs(e), titre: `${b.nom} : il manque ${euros(Math.abs(e))} de mouvements`, detail: `Le solde passe de ${euros(b.ouverture)} à ${euros(b.cloture)}, mais les mouvements importés ne donnent pas ce résultat. Une page ou un mois manque peut-être.`, action: "Vérifiez les relevés importés et demandez les pages manquantes." });
      }
      if (b.type === "courant") {
        const presents = new Set(l.map((m) => m.date.slice(0, 7))), manquants: string[] = [];
        for (let m = c.ex.debut.slice(0, 7); m <= c.ex.fin.slice(0, 7); m = plusJours(`${m}-28`, 5).slice(0, 7)) if (!presents.has(m)) manquants.push(`${m.slice(5)}/${m.slice(0, 4)}`);
        if (manquants.length) r.push({ cle: `${b.id}-mois`, gravite: manquants.length > 2 ? "majeure" : "mineure", titre: `${b.nom} : aucun mouvement sur ${pluriel(manquants.length, "mois", "mois")}`, detail: `Mois sans mouvement : ${manquants.join(", ")}.`, action: "Demandez ces relevés. Le syndic doit en transmettre une copie au conseil syndical dès réception." });
      }
      return r;
    }),
  },
  {
    code: "B07", famille: "banque", nom: "Le compte n'est jamais à découvert", refs: ["L65-18", "D67-35"],
    manque: (c) => sansBanque(c) || (!c.ex.mouvements.some((m) => m.solde !== null) && c.ex.comptesBancaires.every((b) => b.ouverture === null) && "Indiquez le solde d'ouverture de chaque relevé, page Documents."),
    executer: (c) => c.ex.comptesBancaires.flatMap((b) => {
      let s = b.ouverture;
      const negatifs: { m: Mouvement; s: number }[] = [];
      for (const m of c.ex.mouvements.filter((x) => x.compteId === b.id).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))) {
        if (s !== null) s += m.montant;
        const v = m.solde ?? s;
        if (v !== null && v < 0) negatifs.push({ m, s: v });
      }
      if (!negatifs.length) return [];
      const pire = negatifs.reduce((x, y) => (y.s < x.s ? y : x));
      return [{ cle: b.id, gravite: "majeure" as const, banque: [pire.m], titre: `${b.nom} à découvert jusqu'à ${euros(pire.s)}`, detail: `Le compte passe sous zéro à partir du ${date(negatifs[0].m.date)}.`, action: "Demandez la cause : impayés, dépenses non appelées ou budget trop faible. Le syndic ne peut pas avancer de fonds au syndicat." }];
    }),
  },
  {
    code: "B08", famille: "banque", nom: "Aucun retrait d'espèces ni paiement inhabituel", refs: ["L65-18", "D05-6"], manque: sansBanque,
    executer: (c) => c.ex.mouvements.filter((m) => m.montant < 0 && /retrait|\bdab\b|especes|carte \d|paypal|western union/.test(sansAccent(m.libelle))).map((m) => ({
      cle: m.id, gravite: "critique" as const, enjeu: -m.montant, banque: [m], titre: `Retrait ou paiement inhabituel : ${euros(-m.montant)}`, detail: `« ${m.libelle} », le ${date(m.date)}. Une copropriété règle normalement ses factures par virement, prélèvement ou chèque.`, action: "Demandez qui a fait cette opération et le justificatif." })),
  },
  {
    code: "B09", famille: "banque", nom: "La copropriété ne paie ni agios ni pénalités", refs: ["L65-18"], manque: (c) => sansEcritures(c) && sansBanque(c),
    executer: (c) => {
      const motif = /agios?\b|interets? debiteurs?|commission d.intervention|penalite|majoration (de )?retard|rejet/;
      const e = c.charges.filter((x) => net(x) > 0 && dit(x, motif)), m = e.length ? [] : c.ex.mouvements.filter((x) => x.montant < 0 && motif.test(sansAccent(x.libelle)));
      const s = e.reduce((t, x) => t + net(x), 0) - m.reduce((t, x) => t + x.montant, 0);
      return s ? [{ cle: "agios", gravite: "mineure", enjeu: s, ecritures: e, banque: m, poste: e[0] ? posteDe(e[0].compte) : undefined, titre: `Agios ou pénalités payés : ${euros(s)}`, detail: "Ces frais viennent d'un découvert, d'un rejet ou d'un paiement en retard.", action: "Demandez la cause. Si le syndic a tardé à payer ou à appeler les fonds, demandez-lui de prendre ces frais à sa charge." }] : [];
    },
  },
  {
    code: "B10", famille: "banque", nom: "Aucun paiement en double sur les relevés", refs: ["D05-6", "L65-18"], manque: sansBanque,
    executer: (c) => {
      // Déjà signalé par C07 quand les deux factures sont en comptabilité.
      const pris = (m: Mouvement) => c.rapprochement?.parBanque.has(m.id);
      return [...parCle(c.ex.mouvements.filter((m) => m.montant < -2000), (m) => `${m.compteId}|${m.montant}`).values()].flatMap((g) => g.sort((a, b) => (a.date < b.date ? -1 : 1)).slice(1).flatMap((m, i) => {
        const p = g[i];
        return jours(p.date, m.date) <= 20 && ressemblance(p.libelle, m.libelle) >= 0.67 && !(pris(p) && pris(m)) ? [{ cle: m.id, gravite: "critique" as const, enjeu: -m.montant, banque: [p, m], titre: `Même paiement débité deux fois : ${euros(-m.montant)}`, detail: `« ${m.libelle} » est débité le ${date(p.date)} et le ${date(m.date)}.`, action: "Demandez au syndic de récupérer le second paiement." }] : [];
      }));
    },
  },
  {
    code: "B11", famille: "banque", nom: "Les relevés s'enchaînent d'un exercice à l'autre", refs: ["L65-18", "D05-8"],
    manque: (c) => !c.ex.comptesBancaires.some((b) => b.ouverture !== null && clotureAvant(c, b.id) !== null) && "Indiquez le solde de clôture bancaire de l'exercice précédent, page Documents.",
    executer: (c) => c.ex.comptesBancaires.flatMap((b) => {
      const avant = clotureAvant(c, b.id), e = b.ouverture === null || avant === null ? 0 : b.ouverture - avant;
      return e ? [{ cle: b.id, gravite: "majeure" as const, enjeu: Math.abs(e), titre: `${b.nom} : ${euros(Math.abs(e))} d'écart à l'ouverture`, detail: `Le relevé finissait à ${euros(avant!)} l'exercice précédent. Il commence à ${euros(b.ouverture!)}.`, action: "Vérifiez les deux relevés. S'ils sont exacts, demandez les mouvements manquants entre les deux dates." }] : [];
    }),
  },
  {
    code: "B12", famille: "banque", nom: `Les fournisseurs sont payés en moins de ${DELAI_PAIEMENT} jours`, refs: ["L65-18"], manque: sansCroisement,
    executer: (c) => {
      const payes = c.trace!.liens.filter((l) => l.banque[0].montant < 0), l = payes.filter((x) => x.delai > DELAI_PAIEMENT);
      return l.length ? [{ cle: "lenteur", gravite: l.length > 2 && l.length > payes.length * 0.2 ? "majeure" : "mineure", ecritures: l.flatMap((x) => x.unites.flatMap((u) => u.ecritures)), banque: l.flatMap((x) => x.banque), titre: `${pluriel(l.length, "facture payée", "factures payées")} plus de ${DELAI_PAIEMENT} jours après ${l.length > 1 ? "leur" : "sa"} date`,
        detail: `Sur ${pluriel(payes.length, "paiement retrouvé", "paiements retrouvés")} en banque, le plus lent a pris ${Math.max(...l.map((x) => x.delai))} jours. Ce repère de ${DELAI_PAIEMENT} jours n'est pas un seuil légal pour les copropriétés.`, action: "Demandez la raison du retard : facture contestée, trésorerie insuffisante ou oubli." }] : [];
    },
  },
  {
    code: "B13", famille: "banque", nom: "Le bénéficiaire du paiement est bien le fournisseur", refs: ["L65-18", "D05-6"], manque: sansCroisement,
    executer: (c) => (c.rapprochement?.liens ?? []).flatMap((l) => {
      const m = l.banque[0], u = l.unites[0], tiers = u && tiersDe(u.ecritures[0]);
      if (l.type !== "exact" || m.montant > -10000 || !tiers || !cleTiers(tiers) || /\b(cheque|chq|internet|interne|remise|carte|cb|livret|travaux)\b/.test(sansAccent(m.libelle))) return [];
      // Il faut un nom en toutes lettres sur le relevé, et aucun mot commun avec l'écriture.
      const nom = mots(m.libelle).filter((x) => !/\d/.test(x));
      return nom.length && !ressemblance(u.texte, m.libelle) ? [{ cle: m.id, gravite: "majeure" as const, enjeu: -m.montant, banque: [m], ecritures: u.ecritures, titre: `Bénéficiaire différent du fournisseur : ${euros(-m.montant)}`,
        detail: `Les comptes disent « ${tiers} ». Le relevé montre « ${m.libelle} » le ${date(m.date)}, pour le même montant.`, action: "Demandez à qui la somme a été versée et pourquoi le nom diffère : sigle, affacturage ou erreur." }] : [];
    }),
  },

  /* ================= Charges et budget */
  {
    code: "P01", famille: "charges", nom: "Le budget voté est respecté", refs: ["L65-14-1", "D05-8"], manque: (c) => sansEcritures(c) || sansBudget(c),
    executer: (c) => {
      const t = c.ex.parametres.toleranceBudget / 100, r: Brut[] = [];
      const reel = c.charges.filter((e) => estCourante(e.compte)), s = total(reel), e = s / c.budgetCourant - 1;
      if (e > t / 2) r.push({ cle: "total", gravite: e > t ? "majeure" : "mineure", enjeu: s - c.budgetCourant, titre: `Budget dépassé de ${pourcent(e)}`, detail: `Charges courantes : ${euros(s)}. Budget voté : ${euros(c.budgetCourant)}. La différence sera réclamée aux copropriétaires à l'approbation des comptes.`, action: "Demandez au syndic d'expliquer chaque poste en dépassement." });
      for (const [poste, l] of budgetParPoste(c.ex)) {
        const v = total(reel.filter((x) => posteDe(x.compte) === poste)), x = l ? v / l - 1 : 0;
        if (l > 0 && x > t && v - l >= 5000) r.push({ cle: poste, gravite: x > 0.3 && v - l > 50000 ? "majeure" : "mineure", enjeu: v - l, poste, ecritures: reel.filter((y) => posteDe(y.compte) === poste), titre: `${nomCompte(poste)} : ${ecart(x)} par rapport au budget`, detail: `Réalisé : ${euros(v)}. Voté : ${euros(l)}. Dépassement : ${euros(v - l)}.`, action: "Comparez les factures au budget et demandez la cause du dépassement." });
      }
      return r;
    },
  },
  {
    code: "P02", famille: "charges", nom: "Chaque dépense courante est prévue au budget", refs: ["L65-14-1", "D67-43"], manque: (c) => sansEcritures(c) || sansBudget(c),
    executer: (c) => {
      const b = budgetParPoste(c.ex);
      return [...parCle(c.charges.filter((e) => estCourante(e.compte) && !b.has(posteDe(e.compte))), (e) => posteDe(e.compte))].flatMap(([poste, l]) => total(l) > 0 ? [{
        cle: poste, gravite: total(l) > 50000 ? "majeure" as const : "mineure" as const, enjeu: total(l), ecritures: l, poste, titre: `Dépense non prévue au budget : ${nomCompte(poste)}, ${euros(total(l))}`, detail: "Ce poste ne figure pas dans le budget voté.", action: "Demandez pourquoi cette dépense n'a pas été soumise au vote." }] : []);
    },
  },
  {
    code: "P03", famille: "charges", nom: "Les postes évoluent normalement d'une année à l'autre", refs: ["L65-14-3", "D67-11"], manque: sansAvant,
    executer: (c) => {
      const t = c.ex.parametres.toleranceAnnuelle / 100, avant = precedentParPoste(c);
      return [...avant].flatMap(([poste, a]) => {
        const l = c.charges.filter((e) => posteDe(e.compte) === poste), v = total(l), x = a > 0 ? v / a - 1 : 0;
        if (a <= 0 || Math.abs(x) <= t || Math.abs(v - a) < 10000 || !estCourante(poste)) return [];
        return [{ cle: poste, gravite: x < 0 ? "info" as const : "mineure" as const, enjeu: Math.max(0, v - a), ecritures: l, poste, titre: `${nomCompte(poste)} : ${ecart(x)} en un an`, detail: `${euros(a)} l'exercice précédent, ${euros(v)} cette année.${x < 0 ? " Une facture manque peut-être." : ""}`, action: x < 0 ? "Vérifiez que toutes les factures de l'année sont comptées." : "Demandez la cause : prix, quantité ou dépense inhabituelle." }];
      });
    },
  },
  {
    code: "P04", famille: "charges", nom: "Les contrats réguliers ne sont pas facturés trop souvent", refs: ["D05-2", "D05-3"], manque: sansEcritures,
    executer: (c) => {
      const mois = Math.round(jours(c.ex.debut, c.ex.fin) / 30.4);
      return [...parCle(c.factures.filter((f) => f.montant < 0 && /^(611|614|621|612|613)/.test(f.compte)), (f) => `${posteDe(f.compte)}|${cleTiers(f.tiers)}`).values()].flatMap((g) => {
        if (g.length < 3) return [];
        const m = mediane(g.map((f) => -f.montant)), reguliers = g.filter((f) => Math.abs(-f.montant - m) <= m * 0.15).sort((a, b) => (a.date < b.date ? -1 : 1));
        const pas = mediane(reguliers.slice(1).map((f, i) => jours(reguliers[i].date, f.date)));
        const attendu = pas > 25 && pas < 36 ? mois : pas > 80 && pas < 100 ? Math.round(mois / 3) : 0;
        if (!attendu || reguliers.length <= attendu) return [];
        const trop = reguliers.length - attendu, f = reguliers.at(-1)!;
        return [{ cle: `${posteDe(f.compte)}|${cleTiers(f.tiers)}`, gravite: "majeure" as const, enjeu: trop * m, poste: posteDe(f.compte), ecritures: reguliers.flatMap((x) => x.ecritures),
          titre: `${f.tiers} : ${reguliers.length} factures au lieu de ${attendu}`, detail: `Le contrat paraît ${attendu === mois ? "mensuel" : "trimestriel"}. ${pluriel(trop, "facture")} de trop, soit environ ${euros(trop * m)}.`, action: "Comparez avec le contrat et demandez un avoir si une période est facturée deux fois." }];
      });
    },
  },
  {
    code: "P05", famille: "charges", nom: "Aucune facture n'a un montant anormal", refs: ["D05-6", "L65-18-1"], manque: sansEcritures,
    executer: (c) => [...parCle(c.factures.filter((f) => f.montant < 0 && cleTiers(f.tiers)), (f) => `${f.compte}|${cleTiers(f.tiers)}`).values()].flatMap((g) => {
      if (g.length < 4) return [];
      const m = mediane(g.map((f) => -f.montant)), e = mediane(g.map((f) => Math.abs(-f.montant - m))) || m * 0.05;
      return g.filter((f) => -f.montant > m * 1.5 && -f.montant - m > 5 * e && -f.montant - m > 10000).map((f) => ({ cle: f.id, gravite: "mineure" as const, enjeu: -f.montant - m, ecritures: f.ecritures, poste: posteDe(f.compte), titre: `Facture inhabituelle : ${f.tiers}, ${euros(-f.montant)}`, detail: `Ce fournisseur facture d'habitude autour de ${euros(m)}.`, action: "Demandez la facture et le détail du supplément." }));
    }),
  },
  {
    code: "P06", famille: "charges", nom: "Les travaux ne sont pas comptés en charges courantes", refs: ["D67-44", "D67-45", "L65-14-1"], manque: sansEcritures,
    executer: (c) => c.factures.filter((f) => f.montant < 0 && /^(614|615|604|605|606)/.test(f.compte)).flatMap((f) => {
      const mot = /refection|ravalement|renovation|remplacement (de la |de l.|du |des )?(chaudiere|ascenseur|toiture|colonne|canalisation|porte)|etancheite|isolation|mise aux normes|creation|installation|construction|diagnostic|audit|etude|maitrise d.oeuvre/.test(sansAccent(f.ecritures[0].libelle));
      const gros = -f.montant >= Math.max(300000, c.budgetCourant * 0.08);
      if (!(mot && -f.montant >= 50000) && !gros) return [];
      return [{ cle: f.id, gravite: mot && gros ? "majeure" as const : "mineure" as const, enjeu: -f.montant, ecritures: f.ecritures, poste: posteDe(f.compte), titre: `Travaux comptés en charges courantes : ${f.ecritures[0].libelle}, ${euros(-f.montant)}`,
        detail: "Hors maintenance, les travaux et les études sont votés à part et inscrits aux comptes 671 à 673. Les passer en charges courantes évite le vote de l'assemblée et fausse la répartition entre vendeur et acheteur.",
        action: "Demandez la décision d'assemblée qui a autorisé ces travaux, ou la preuve qu'il s'agit de maintenance." }];
    }),
  },
  {
    code: "P07", famille: "charges", nom: "La mise en concurrence a été faite au-dessus du seuil voté", refs: ["L65-21", "D67-19-2"],
    manque: (c) => sansEcritures(c) || (!c.ex.parametres.seuilConcurrence && !c.ex.parametres.seuilConseil && "Indiquez les seuils votés en assemblée, page Réglages."),
    executer: (c) => {
      const { seuilConcurrence: s, seuilConseil: a } = c.ex.parametres, r: Brut[] = [];
      const ok = c.ex.reponses["concurrence"] === "oui";
      const l = c.factures.filter((f) => f.montant < 0 && !estSyndic(c, f.tiers) && !/^(601|602|603|616|63|64|66|68)/.test(f.compte));
      for (const g of parCle(l, (f) => cleTiers(f.tiers) || f.id).values()) {
        const t = -g.reduce((x, f) => x + f.montant, 0), max = Math.max(...g.map((f) => -f.montant)), f = g[0];
        const base = { ecritures: g.flatMap((x) => x.ecritures), poste: posteDe(f.compte), cle: cleTiers(f.tiers) || f.id };
        if (s && t >= s && !ok) {
          const decoupe = max < s && g.length > 1 && g.length < 4;
          r.push({ ...base, gravite: max >= s ? "majeure" : "mineure", enjeu: t, titre: `${f.tiers || f.ecritures[0].libelle} : ${euros(t)} sans mise en concurrence prouvée`, detail: `Le seuil voté est de ${euros(s)}. ${decoupe ? "Chaque facture reste sous le seuil, mais leur total le dépasse." : max < s ? "Le total de l'année dépasse ce seuil." : "Une facture dépasse ce seuil."}`, action: "Demandez les devis comparés et l'avis du conseil syndical." });
        } else if (a && max >= a && c.ex.reponses["consultation"] !== "oui") r.push({ ...base, gravite: "mineure", enjeu: max, titre: `${f.tiers || f.ecritures[0].libelle} : avis du conseil syndical à vérifier`, detail: `Une facture de ${euros(max)} dépasse le seuil de consultation de ${euros(a)}.`, action: "Retrouvez la trace de l'avis du conseil syndical." });
      }
      return r;
    },
  },
  {
    code: "P08", famille: "charges", nom: "Aucune dépense privative n'est payée par tous", refs: ["L65-10", "D67-45-1"], manque: sansEcritures,
    executer: (c) => c.factures.filter((f) => f.montant < 0 && !f.compte.startsWith("62") && /\b(appt|appartement|logement|chez (m|mme|mr)|lot n?°? ?\d+|partie privative|balcon de)\b/.test(sansAccent(f.ecritures[0].libelle))).map((f) => ({
      cle: f.id, gravite: "mineure" as const, enjeu: -f.montant, ecritures: f.ecritures, poste: posteDe(f.compte), titre: `Dépense peut-être privative : ${f.ecritures[0].libelle}, ${euros(-f.montant)}`, detail: "Le libellé vise un logement précis. Une dépense sur une partie privative n'est pas à la charge de tous.", action: "Demandez l'origine du problème. Si elle est privative, la dépense revient au copropriétaire concerné." })),
  },
  {
    code: "P09", famille: "charges", nom: "Les dépenses se retrouvent sur les relevés de banque", refs: ["L65-14-3", "D05-6"],
    // Avec un compte 512, les contrôles B01 à B03 font ce travail écriture par écriture.
    manque: (c) => sansCroisement(c) || (c.tresorerie && "Remplacé par les contrôles Banque, plus précis avec votre grand livre."),
    executer: (c) => {
      const fin = c.ex.mouvements.reduce((m, x) => (x.date > m ? x.date : m), "");
      return c.trace!.unitesSeules.filter((u) => u.montant < 0).map((u) => {
        const f = u as Facture, recent = jours(f.date, fin) < 60;
        return { cle: f.id, gravite: recent ? "info" as const : "majeure" as const, enjeu: -f.montant, ecritures: f.ecritures, poste: posteDe(f.compte), titre: `Dépense introuvable en banque : ${decrire(f)}`, detail: `Aucun paiement de ${euros(-f.montant)} n'a été retrouvé.${recent ? " La facture est récente et n'est peut-être pas encore payée." : ""}`, action: recent ? "Vérifiez le relevé des mois suivants." : "Demandez la preuve du paiement, ou confirmez que la facture reste due à la clôture." };
      });
    },
  },
  {
    code: "P10", famille: "charges", nom: "L'immeuble est assuré", refs: ["L65-9-1", "L65-18"], manque: sansEcritures,
    executer: (c) => c.charges.some((e) => e.compte.startsWith("616") || dit(e, /assurance|multirisque/)) || c.ex.reponses["assurance-rc"] === "oui" ? [] : [{ cle: "assurance", gravite: "critique", titre: "Aucune prime d'assurance dans les comptes", detail: "Le syndicat doit être assuré pour sa responsabilité civile.", action: "Demandez tout de suite l'attestation d'assurance en cours." }],
  },
  {
    code: "P11", famille: "charges", nom: "Aucune facture habituelle ne manque", refs: ["D05-2", "L65-14-3"], manque: sansEcritures,
    executer: (c) => {
      const r: Brut[] = [], avant = c.avant ? facturesDe(c.avant.ecritures.filter((e) => !estANouveau(e))) : [], rythme = ["", "chaque mois", "tous les deux mois", "chaque trimestre"];
      for (const [cle, g] of parCle(c.factures.filter((f) => f.montant < 0 && /^(60[1-3]|61[1-4]|621(?![2-9]))/.test(f.compte) && cleTiers(f.tiers)), (f) => `${f.compte}|${cleTiers(f.tiers)}`)) {
        const t = trous(g.map((f) => f.date), c.ex.debut, c.ex.fin, avant.filter((f) => f.montant < 0 && f.compte === g[0].compte && memeTiers(f, g[0])).map((f) => f.date));
        if (!t?.manquants.length) continue;
        const m = mediane(g.map((f) => -f.montant)), poste = posteDe(g[0].compte);
        r.push({ cle, gravite: "majeure", enjeu: m * t.manquants.length, poste, titre: `${g[0].tiers} : ${pluriel(t.manquants.length, "facture manquante", "factures manquantes")}`, detail: `Ce fournisseur facture ${rythme[t.periode]}. Rien autour du ${t.manquants.map(date).join(", du ")}. Montant habituel : ${euros(m)}.`, action: "Demandez la facture. Si elle n'est pas arrivée, la charge devait être inscrite au compte 408 (factures non parvenues)." });
      }
      const budget = budgetParPoste(c.ex), precedent = precedentParPoste(c);
      for (const poste of new Set([...budget.keys(), ...precedent.keys()])) {
        const attendu = budget.get(poste) ?? precedent.get(poste)!;
        // L'assurance a son propre contrôle (P10). Les réparations et les suppléments peuvent être nuls.
        if (!/^(60[1-3]|611|614|621|63)/.test(poste) || attendu < 10000 || c.charges.some((e) => posteDe(e.compte) === poste)) continue;
        r.push({ cle: `poste-${poste}`, gravite: "majeure", enjeu: attendu, poste, titre: `Aucune dépense enregistrée : ${nomCompte(poste)}`, detail: `${euros(attendu)} étaient ${budget.has(poste) ? "prévus au budget" : "dépensés l'exercice précédent"}. Ce poste est vide cette année.`, action: "Demandez si les factures ont été reçues, ou inscrites sur un autre compte." });
      }
      return r;
    },
  },

  {
    code: "C18", famille: "comptabilite", nom: "Aucune facture n'est découpée en plusieurs", refs: ["D05-6", "A05-4"], manque: sansEcritures,
    executer: (c) => decoupees(c.factures).map(({ total: t, parts }) => ({ cle: t.id, gravite: "majeure" as const, enjeu: -t.montant, ecritures: [t, ...parts].flatMap((f) => f.ecritures), poste: posteDe(t.compte),
      titre: `${parts.length} factures de ${t.tiers} font exactement le total d'une autre : ${euros(-t.montant)}`, detail: `${parts.map((f) => `${euros(-f.montant)} le ${date(f.date)}`).join(" + ")} = ${euros(-t.montant)}, déjà facturés le ${date(t.date)}. La même prestation a pu être facturée en une fois, puis en morceaux.`,
      action: "Demandez toutes ces factures et comparez les travaux décrits. Si ce sont des acomptes, ils doivent être déduits de la facture finale." })),
  },
  {
    code: "C19", famille: "comptabilite", nom: "Aucune facture ne revient avec un montant retouché", refs: ["D05-6", "A05-4"], manque: sansEcritures,
    executer: (c) => retouchees(c.factures).map(([p, f]) => ({ cle: f.id, gravite: "majeure" as const, enjeu: Math.min(-p.montant, -f.montant), ecritures: [...p.ecritures, ...f.ecritures], poste: posteDe(f.compte), confiance: interverti(p.montant, f.montant) ? 72 : 60,
      titre: `Facture presque identique : ${f.tiers}, ${euros(-p.montant)} puis ${euros(-f.montant)}`, detail: `Même fournisseur et même objet, « ${f.ecritures[0].libelle} », le ${date(p.date)} et le ${date(f.date)}. ${interverti(p.montant, f.montant) ? "Les deux montants ont les mêmes chiffres dans un autre ordre." : "Seul le montant change, de peu."}`, action: "Demandez les deux factures et vérifiez qu'elles portent sur deux interventions différentes." })),
  },
  {
    code: "C20", famille: "comptabilite", nom: "La balance du syndic correspond au grand livre", refs: ["A05-2", "A05-5"], manque: (c) => sansPartieDouble(c) || (!c.ex.balance.length && "Importez la balance générale."),
    executer: (c) => c.ex.balance.filter((l) => !c.ex.balance.some((x) => x !== l && x.compte.startsWith(l.compte))).flatMap((l) => {
      // « 615000 » dans la balance et « 615 » au grand livre désignent le même compte.
      const court = l.compte.replace(/0+$/, ""), cle = !c.ecritures.some((x) => x.compte.startsWith(l.compte)) && court.length >= 3 && c.ecritures.some((x) => x.compte === court) ? court : l.compte, gl = c.solde(cle), e = l.solde - gl;
      return Math.abs(e) > 100 ? [{ cle: l.compte, gravite: "majeure" as const, enjeu: Math.abs(e), ecritures: c.ecritures.filter((x) => x.compte.startsWith(cle)).slice(0, 60), poste: estCharge(l.compte) ? posteDe(l.compte) : undefined,
        titre: `Compte ${l.compte} : ${euros(Math.abs(e))} d'écart entre balance et grand livre`, detail: `Balance : ${euros(l.solde)}. Grand livre : ${euros(gl)}. Les deux documents devraient donner le même solde.`, action: "Demandez quel document est à jour et la liste des écritures passées entre les deux éditions." }] : [];
    }),
  },
  {
    code: "C21", famille: "comptabilite", nom: "Aucune facture ne cumule les signes d'alerte", refs: ["D05-6", "L65-18-1"], manque: sansEcritures,
    executer: (c) => {
      const nombre = new Map<string, number>(), avecDocs = !sansPieces(c);
      for (const f of [...c.factures, ...anterieurs(c).flatMap((e) => facturesDe(e.ecritures))]) nombre.set(cleTiers(f.tiers), (nombre.get(cleTiers(f.tiers)) ?? 0) + 1);
      return c.factures.filter((f) => f.montant <= -30000 && estCourante(f.compte)).flatMap((f) => {
        const m = -f.montant, signes = [
          !f.piece && "aucun numéro de pièce", m >= 50000 && m % 10000 === 0 && "montant tout rond", nombre.get(cleTiers(f.tiers)) === 1 && "fournisseur vu une seule fois",
          mots(f.ecritures[0].libelle).filter((x) => !cleTiers(f.tiers).includes(x)).length < 2 && "objet imprécis", c.trace && !c.trace.parEcriture.has(f.id) && "paiement introuvable en banque", avecDocs && !c.justificatifs.has(f.id) && "facture non fournie",
        ].filter(Boolean);
        return signes.length >= 3 ? [{ cle: f.id, gravite: signes.length > 3 ? "majeure" as const : "mineure" as const, confiance: 20 + signes.length * 8, enjeu: m, ecritures: f.ecritures, poste: posteDe(f.compte), titre: `Facture à examiner de près : ${f.tiers || f.ecritures[0].libelle}, ${euros(m)}`,
          detail: `Elle cumule ${signes.length} signes : ${signes.join(", ")}. Aucun ne prouve quoi que ce soit, mais leur réunion justifie de voir la facture.`, action: "Demandez la facture et le bon d'intervention. Vérifiez que l'entreprise existe et que le travail a été fait." }] : [];
      });
    },
  },

  /* ================= Fournisseurs et pièces */
  {
    code: "V01", famille: "fournisseurs", nom: "Les coordonnées bancaires des fournisseurs ne changent pas", refs: ["L65-18", "D05-6"], manque: (c) => sansPieces(c) || (!c.docs.some((p) => p.champs.iban) && "Aucun IBAN n'a été lu sur les factures."),
    executer: (c) => {
      const l = c.docs.filter((p) => p.type === "facture" && p.champs.iban && p.champs.fournisseur && p.champs.date).sort((a, b) => (a.champs.date! < b.champs.date! ? -1 : 1));
      return l.flatMap((p, i) => {
        const q = l.slice(0, i).findLast((x) => memeFournisseur(x.champs.fournisseur!, p.champs.fournisseur!));
        return q && q.champs.iban !== p.champs.iban && p.exerciceId === c.ex.id ? [{ cle: p.id.slice(0, 16), gravite: "majeure" as const, enjeu: p.champs.ttc, pieces: [q.id, p.id], ecritures: c.factures.find((f) => c.justificatifs.get(f.id)?.includes(p))?.ecritures,
          titre: `Nouvelles coordonnées bancaires : ${p.champs.fournisseur}`, detail: `Facture du ${date(q.champs.date!)} : ${ecrireIban(q.champs.iban!)}. Facture du ${date(p.champs.date!)} : ${ecrireIban(p.champs.iban!)}. Un changement de banque est possible, mais c'est aussi la méthode des faux relevés d'identité bancaire.`,
          action: "Faites confirmer le changement par le fournisseur, en l'appelant à un numéro déjà connu et non à celui de la facture." }] : [];
      });
    },
  },
  {
    code: "V02", famille: "fournisseurs", nom: "Deux fournisseurs n'ont pas le même compte bancaire", refs: ["L65-18", "D05-6"], manque: (c) => sansPieces(c) || (!c.docs.some((p) => p.champs.iban) && "Aucun IBAN n'a été lu sur les factures."),
    executer: (c) => [...parCle(c.docs.filter((p) => p.type === "facture" && p.champs.fournisseur), (p) => p.champs.iban ?? "")].flatMap(([iban, l]) => {
      const q = l.find((x) => !memeFournisseur(x.champs.fournisseur!, l[0].champs.fournisseur!));
      return q && l.some((p) => p.exerciceId === c.ex.id) ? [{ cle: iban, gravite: "critique" as const, enjeu: l.reduce((s, p) => s + (p.champs.ttc ?? 0), 0), pieces: l.map((p) => p.id), titre: `Même compte bancaire pour deux fournisseurs : ${l[0].champs.fournisseur} et ${q.champs.fournisseur}`,
        detail: `Les deux factures demandent un paiement sur ${ecrireIban(iban)}. Une société d'affacturage ou deux sociétés liées peuvent l'expliquer.`, action: "Demandez au syndic à qui appartient ce compte et le lien entre les deux entreprises." }] : [];
    }),
  },
  {
    code: "V03", famille: "fournisseurs", nom: "Le montant comptabilisé est celui de la facture", refs: ["D05-6", "A05-4"], manque: sansPieces,
    executer: (c) => c.factures.flatMap((f) => {
      const l = c.justificatifs.get(f.id) ?? [], p = l.find((x) => x.champs.ttc !== undefined);
      if (!p || l.some((x) => x.champs.ttc === -f.montant) || Math.abs(p.champs.ttc! + f.montant) <= 100) return [];
      const e = -f.montant - p.champs.ttc!;
      return [{ cle: f.id, gravite: e > 0 ? "majeure" as const : "mineure" as const, enjeu: Math.abs(e), ecritures: f.ecritures, poste: posteDe(f.compte), titre: `Montant différent de la facture : ${f.tiers}, ${euros(Math.abs(e))} ${e > 0 ? "de trop" : "de moins"}`,
        detail: `Le document indique ${euros(p.champs.ttc!)}. Les comptes enregistrent ${euros(-f.montant)}. Vérifiez d'abord que le montant a été bien lu sur le document.`, action: "Ouvrez la facture et comparez. Si l'écart est réel, demandez la correction de l'écriture." }];
    }),
  },
  {
    code: "V04", famille: "fournisseurs", nom: "Chaque dépense a sa facture dans les documents", refs: ["L65-18-1", "D05-6"], manque: sansPieces,
    executer: (c) => {
      const l = c.factures.filter((f) => f.montant < 0 && !c.justificatifs.has(f.id)), s = -l.reduce((x, f) => x + f.montant, 0), t = c.factures.filter((f) => f.montant < 0).length;
      return l.length ? [{ cle: "absents", gravite: l.length > t * 0.3 ? "majeure" : "mineure", enjeu: s, ecritures: l.flatMap((f) => f.ecritures), titre: `${pluriel(l.length, "facture absente", "factures absentes")} des documents, pour ${euros(s)}`,
        detail: `${t - l.length} dépenses sur ${t} ont leur justificatif. La liste ci-dessous montre celles qui n'en ont pas.`, action: "Demandez ces factures au syndic, puis déposez-les page Documents." }] : [];
    },
  },
  {
    code: "V05", famille: "fournisseurs", nom: "Chaque facture porte un SIRET valide", refs: ["D05-6"], manque: sansPieces,
    executer: (c) => {
      const l = c.docs.filter((p) => p.type === "facture" && p.exerciceId === c.ex.id && !p.champs.siret);
      return l.length ? [{ cle: "siret", gravite: "mineure", pieces: l.map((p) => p.id), enjeu: l.reduce((s, p) => s + (p.champs.ttc ?? 0), 0), titre: `${pluriel(l.length, "facture")} sans SIRET valide`,
        detail: `${l.slice(0, 8).map(nomPiece).join(" ; ")}${l.length > 8 ? "…" : ""}. Ce numéro identifie l'entreprise et il est obligatoire sur une facture. Un document mal scanné peut aussi l'avoir rendu illisible.`, action: "Regardez la facture, puis cherchez l'entreprise dans l'annuaire officiel des entreprises." }] : [];
    },
  },
  {
    code: "V06", famille: "fournisseurs", nom: "Chaque prestation régulière a son contrat", refs: ["L65-21", "L65-18"], manque: (c) => sansEcritures(c) || (!c.docs.some((p) => p.type === "contrat") && "Déposez les contrats, page Documents."),
    executer: (c) => [...parCle(c.factures.filter((f) => f.montant < 0 && /^(611|614|616)/.test(f.compte)), (f) => cleTiers(f.tiers))].filter(([, l]) => !c.docs.some((p) => p.type === "contrat" && memeFournisseur(p.champs.fournisseur ?? p.nom, l[0].tiers))).map(([cle, l]) => {
      const s = -l.reduce((x, f) => x + f.montant, 0);
      return { cle, gravite: "mineure" as const, enjeu: s, ecritures: l.flatMap((f) => f.ecritures), poste: posteDe(l[0].compte), titre: `Contrat absent : ${l[0].tiers}, ${euros(s)} par an`, detail: `${pluriel(l.length, "facture")} en ${nomCompte(l[0].compte).toLowerCase()}, sans contrat dans les documents. Le prix et la fréquence ne peuvent pas être vérifiés.`, action: "Demandez le contrat signé et déposez-le page Documents." };
    }),
  },
  {
    code: "V07", famille: "fournisseurs", nom: "Les tarifs des contrats évoluent normalement", refs: ["L65-21", "L65-14-3"], manque: (c) => sansEcritures(c) || (!c.avant?.ecritures.length && "Ajoutez les comptes de l'exercice précédent."),
    executer: (c) => {
      const avant = facturesDe(c.avant!.ecritures.filter((e) => !estANouveau(e))).filter((f) => f.montant < 0);
      return [...parCle(c.factures.filter((f) => f.montant < 0 && /^(611|612|613|614|616|621)/.test(f.compte) && cleTiers(f.tiers)), (f) => `${cleTiers(f.tiers)}|${compteOfficiel(f.compte)}`)].flatMap(([cle, l]) => {
        const a = avant.filter((f) => cleTiers(f.tiers) === cleTiers(l[0].tiers) && compteOfficiel(f.compte) === compteOfficiel(l[0].compte));
        if (!a.length) return [];
        const x = mediane(a.map((f) => -f.montant)), y = mediane(l.map((f) => -f.montant)), e = y / x - 1, s = Math.round((y - x) * l.length);
        // Même nombre de factures à peu près : sinon c'est le rythme qui a changé, pas le prix.
        return e > 0.1 && s >= 5000 && Math.abs(a.length - l.length) <= Math.max(1, a.length * 0.2) ? [{ cle, gravite: e > 0.25 ? "majeure" as const : "mineure" as const, enjeu: s, ecritures: l.flatMap((f) => f.ecritures), poste: posteDe(l[0].compte), titre: `Tarif en hausse de ${pourcent(e)} : ${l[0].tiers}`,
          detail: `${nomCompte(l[0].compte)} : la facture habituelle passe de ${euros(x)} à ${euros(y)} en un an.`, action: "Comparez avec la clause de révision du contrat. Demandez au besoin une mise en concurrence." }] : [];
      });
    },
  },
  {
    code: "V08", famille: "fournisseurs", nom: "Un même numéro de facture n'existe qu'en une version", refs: ["D05-6", "A05-4"], manque: sansPieces,
    executer: (c) => [...parCle(c.docs.filter((p) => p.type === "facture" && p.champs.numero && p.champs.ttc !== undefined), (p) => sansAccent(p.champs.numero!).replace(/[^a-z0-9]/g, ""))].flatMap(([n, l]) => {
      const a = l[0], b = l.find((x) => x.champs.ttc !== a.champs.ttc && (!x.champs.fournisseur || !a.champs.fournisseur || memeFournisseur(x.champs.fournisseur, a.champs.fournisseur)));
      return b && n.length >= 3 && l.some((p) => p.exerciceId === c.ex.id) ? [{ cle: n, gravite: "critique" as const, enjeu: Math.abs(a.champs.ttc! - b.champs.ttc!), pieces: [a.id, b.id], titre: `Deux versions de la facture ${a.champs.numero} : ${a.champs.fournisseur ?? a.nom}`,
        detail: `Un document indique ${euros(a.champs.ttc!)}, l'autre ${euros(b.champs.ttc!)}, sous le même numéro.`, action: "Demandez au fournisseur quelle version est la bonne." }] : [];
    }),
  },

  /* ================= Honoraires du syndic */
  {
    code: "S01", famille: "syndic", nom: "Le forfait facturé est celui du contrat", refs: ["L65-18-1 A", "D67-29", "D67-Annexe 1"], manque: (c) => sansEcritures(c) || (!c.ex.parametres.forfaitSyndic && "Indiquez le forfait annuel du contrat, page Réglages."),
    executer: (c) => {
      const l = c.charges.filter((e) => /^621/.test(e.compte) && !/^(6212|6213)/.test(e.compte)), v = total(l), f = c.ex.parametres.forfaitSyndic, e = v - f;
      if (Math.abs(e) <= 100) return [];
      return [{ cle: "forfait", gravite: e > 0 ? "majeure" : "info", enjeu: Math.max(0, e), ecritures: l, poste: "621", titre: e > 0 ? `Forfait du syndic dépassé de ${euros(e)}` : `Forfait du syndic inférieur au contrat de ${euros(-e)}`, detail: `Facturé : ${euros(v)}. Contrat : ${euros(f)} par an, toutes taxes comprises.`, action: e > 0 ? "Vérifiez les dates et la clause de révision du contrat, puis demandez le remboursement du trop-perçu." : "Vérifiez qu'aucune facture ne manque." }];
    },
  },
  {
    code: "S02", famille: "syndic", nom: "Les suppléments du syndic sont autorisés", refs: ["L65-18-1 A", "D67-29", "D67-Annexe 2"], manque: sansEcritures,
    executer: (c) => {
      const l = c.factures.filter((f) => f.montant < 0 && /^622/.test(f.compte) && !/^6221/.test(f.compte) && !dit(f.ecritures[0], /etat date|mise en demeure|relance/));
      const s = -l.reduce((x, f) => x + f.montant, 0);
      return l.length ? [{ cle: "prestations", gravite: "mineure", enjeu: s, ecritures: l.flatMap((f) => f.ecritures), poste: "622", titre: `Prestations particulières du syndic : ${euros(s)}`, detail: "Seules les prestations de la liste limitative de l'annexe 2 du décret de 1967 peuvent être facturées en plus du forfait.", action: "Comparez chaque ligne à l'annexe 2 et au tarif du contrat." }] : [];
    },
  },
  {
    code: "S03", famille: "syndic", nom: "L'état daté respecte le plafond", refs: ["L65-10-1", "D20-1"], manque: sansEcritures,
    executer: (c) => c.factures.filter((f) => f.montant < 0 && dit(f.ecritures[0], /etat date/)).map((f) => {
      const trop = -f.montant - 38000;
      return { cle: f.id, gravite: "majeure" as const, enjeu: -f.montant, ecritures: f.ecritures, poste: posteDe(f.compte), titre: trop > 0 ? `État daté facturé ${euros(-f.montant)}, au-dessus du plafond` : `État daté payé par la copropriété : ${euros(-f.montant)}`,
        detail: `${trop > 0 ? `Le plafond est de 380 € TTC, soit ${euros(trop)} de trop. ` : ""}Cette somme est due par le seul copropriétaire vendeur. Elle ne doit pas rester dans les charges communes.`, action: "Demandez que la somme soit imputée au vendeur et, au-delà de 380 €, remboursée par le syndic." };
    }),
  },
  {
    code: "S04", famille: "syndic", nom: "Les frais de relance sont imputés au débiteur", refs: ["L65-10-1", "D67-36"], manque: sansEcritures,
    executer: (c) => {
      const l = c.charges.filter((e) => net(e) > 0 && /^62/.test(e.compte) && dit(e, /mise en demeure|relance|contentieux|recouvrement|huissier|commissaire de justice|hypotheque/)), s = total(l);
      return l.length ? [{ cle: "relances", gravite: "mineure", enjeu: s, ecritures: l, poste: posteDe(l[0].compte), titre: `Frais de recouvrement payés par tous : ${euros(s)}`, detail: "À compter de la mise en demeure, les frais nécessaires au recouvrement sont à la charge du seul copropriétaire débiteur.", action: "Demandez l'imputation de ces frais au compte du débiteur, ou la raison qui l'empêche." }] : [];
    },
  },
  {
    code: "S05", famille: "syndic", nom: "Les honoraires sur travaux ont été votés", refs: ["L65-18-1 A", "D67-Annexe 1"], manque: sansEcritures,
    executer: (c) => {
      const l = c.charges.filter((e) => net(e) > 0 && (e.compte.startsWith("6221") || (/^62[12]/.test(e.compte) && dit(e, /honoraires? (sur |de )?(suivi )?(des )?travaux|suivi (de |des )?travaux/)))), s = total(l);
      const travaux = total(c.charges.filter((e) => /^67[12]/.test(e.compte)));
      return l.length ? [{ cle: "travaux", gravite: travaux ? "mineure" : "majeure", enjeu: s, ecritures: l, poste: posteDe(l[0].compte), titre: `Honoraires sur travaux : ${euros(s)}`, detail: `${travaux ? `Ils représentent ${pourcent(s / travaux, 1)} des travaux de l'exercice. ` : "Aucuns travaux votés ne figurent dans l'exercice. "}Ils doivent être votés à la même assemblée que les travaux, en pourcentage du montant hors taxes et à un taux dégressif.`, action: "Retrouvez la résolution dans le procès-verbal d'assemblée." }] : [];
    },
  },
  {
    code: "S06", famille: "syndic", nom: "Les frais inclus dans le forfait ne sont pas refacturés", refs: ["D67-Annexe 1", "L65-18-1 A"], manque: sansEcritures,
    executer: (c) => {
      const l = c.charges.filter((e) => net(e) > 0 && /^62/.test(e.compte) && (e.compte.startsWith("6212") || dit(e, /reprographie|photocopie|frais (de )?(dossier|gestion|ouverture|informatique|bureau)|extranet|immatriculation|archiv/))), s = total(l);
      return l.length ? [{ cle: "inclus", gravite: "mineure", enjeu: s, ecritures: l, poste: posteDe(l[0].compte), titre: `Frais à vérifier, en principe inclus dans le forfait : ${euros(s)}`, detail: "D'après le contrat type, la reprographie et les frais administratifs liés au forfait y sont inclus. Seuls les frais d'envoi sont remboursés en plus.", action: "Demandez la clause du contrat qui autorise ces frais, sinon leur remboursement." }] : [];
    },
  },
  {
    code: "S07", famille: "syndic", nom: "Le syndic n'avance pas d'argent à la copropriété", refs: ["L65-18"], manque: sansEcritures,
    executer: (c) => {
      const l = c.ecritures.filter((e) => /^(46|47|103|512)/.test(e.compte) && dit(e, /avance (du |de )?(cabinet|syndic)|pret (du |de )?syndic|compensation/));
      return l.length ? [{ cle: "avance", gravite: "critique", enjeu: Math.max(...l.map((e) => Math.abs(net(e)))), ecritures: l, titre: "Avance du syndic ou compensation entre comptes", detail: "Un syndic ne peut pas avancer de fonds au syndicat, et le compte bancaire ne peut être ni fusionné ni compensé avec un autre.", action: "Demandez l'explication écrite de ces écritures." }] : [];
    },
  },
  {
    code: "S08", famille: "syndic", nom: "Les contrats passés avec le syndic sont autorisés", refs: ["D67-39", "L65-18-1 A"], manque: (c) => sansEcritures(c) || (!c.dossier.copro.syndic && "Indiquez le nom du syndic, page Réglages."),
    executer: (c) => {
      const l = c.charges.filter((e) => net(e) > 0 && !e.compte.startsWith("62") && estSyndic(c, `${e.tiers} ${e.libelle}`)), s = total(l);
      return l.length ? [{ cle: "conventions", gravite: "majeure", enjeu: s, ecritures: l, titre: `Le syndic facture autre chose que sa gestion : ${euros(s)}`, detail: "Toute convention entre la copropriété et le syndic, ou une société qui lui est liée, demande une autorisation spéciale de l'assemblée.", action: "Demandez la résolution d'assemblée qui autorise cette convention." }] : [];
    },
  },

  /* ================= Fonds de travaux */
  {
    code: "F01", famille: "travaux", nom: "La cotisation au fonds de travaux atteint le minimum légal", refs: ["L65-14-2-1"], manque: (c) => sansBudget(c) || (!cotisation(c) && !anciennete(c) && "Indiquez l'année de construction, page Réglages."),
    executer: (c) => {
      const v = cotisation(c), p = c.ex.parametres.planTravaux, cinq = Math.round(c.budgetCourant * 0.05), min = Math.max(cinq, p ? Math.round(p * 0.025) : 0);
      if (anciennete(c) && anciennete(c) < 10) return [];
      if (v >= min) return [];
      return [{ cle: "cotisation", gravite: "majeure", enjeu: min - v, titre: v ? `Cotisation au fonds de travaux trop faible de ${euros(min - v)}` : "Aucune cotisation au fonds de travaux", detail: `Cotisation de l'année : ${euros(v)}. Minimum légal : ${euros(min)}, soit ${min === cinq ? "5 % du budget voté" : "2,5 % du plan pluriannuel de travaux adopté"}.`, action: "Demandez la mise au vote d'une cotisation conforme à la prochaine assemblée." }];
    },
  },
  {
    code: "F02", famille: "travaux", nom: "Le fonds de travaux est sur un compte séparé", refs: ["L65-18", "L65-14-2-1"], manque: (c) => sansBanque(c) || (!cotisation(c) && "Aucune cotisation au fonds de travaux n'est connue."),
    executer: (c) => {
      const ids = c.ex.comptesBancaires.filter((b) => b.type === "travaux").map((b) => b.id), l = c.ex.mouvements.filter((m) => ids.includes(m.compteId));
      if (!l.length) return [{ cle: "absent", gravite: "majeure", enjeu: cotisation(c), titre: "Aucun relevé du compte du fonds de travaux", detail: "Les cotisations doivent être versées sans délai sur un compte séparé et rémunéré, au nom du syndicat.", action: "Demandez les relevés de ce compte. S'il n'existe pas, le mandat du syndic peut être nul." }];
      const verse = l.filter((m) => m.montant > 0).reduce((s, m) => s + m.montant, 0), du = cotisation(c);
      return verse < du * 0.98 ? [{ cle: "versement", gravite: "majeure", enjeu: du - verse, banque: l.filter((m) => m.montant > 0), titre: `${euros(du - verse)} de cotisations non versées au fonds de travaux`, detail: `Cotisations de l'année : ${euros(du)}. Versements reçus sur le compte : ${euros(verse)}.`, action: "Demandez le virement immédiat de la différence." }] : [];
    },
  },
  {
    code: "F03", famille: "travaux", nom: "Le fonds de travaux ne finance pas les charges courantes", refs: ["L65-14-2-1", "A05-10"], manque: sansBanque,
    executer: (c) => {
      const ids = c.ex.comptesBancaires.filter((b) => b.type === "travaux").map((b) => b.id);
      const affecte = c.ecritures.filter((e) => e.compte.startsWith("705")).reduce((s, e) => s + e.credit, 0);
      const l = c.ex.mouvements.filter((m) => ids.includes(m.compteId) && m.montant < 0), s = -l.reduce((x, m) => x + m.montant, 0);
      return s > affecte ? [{ cle: "retraits", gravite: "critique", enjeu: s - affecte, banque: l, ecritures: c.ecritures.filter((e) => l.some((m) => c.rapprochement?.parBanque.get(m.id)?.unites.some((u) => u.ecritures.includes(e)))), titre: `${euros(s - affecte)} retirés du fonds de travaux sans affectation votée`, detail: "L'assemblée peut affecter ce fonds aux seuls travaux et études prévus par la loi. Aucune écriture d'affectation (compte 705) ne couvre ces retraits.", action: "Demandez la décision d'assemblée. À défaut, demandez le retour de la somme sur le compte du fonds." }] : [];
    },
  },
  {
    code: "F04", famille: "travaux", nom: "Le fonds de travaux est intact en banque", refs: ["L65-18", "L65-14-2-1"], manque: (c) => sansPartieDouble(c) || (!c.ex.comptesBancaires.some((b) => b.type === "travaux" && b.cloture !== null) && "Indiquez le solde de clôture du compte du fonds de travaux, page Documents."),
    executer: (c) => {
      const du = -c.solde("105"), b = c.ex.comptesBancaires.filter((x) => x.type === "travaux").reduce((s, x) => s + (x.cloture ?? 0), 0);
      return du - b > 100 ? [{ cle: "solde", gravite: "majeure", enjeu: du - b, titre: `Il manque ${euros(du - b)} sur le compte du fonds de travaux`, detail: `Le compte 105 doit ${euros(du)} aux travaux. La banque n'en détient que ${euros(b)}.`, action: "Demandez où se trouve la différence et son virement sur le compte du fonds." }] : [];
    },
  },

  /* ================= Copropriétaires */
  {
    code: "T01", famille: "coproprietaires", nom: "Le total des tantièmes est exact", refs: ["L65-10", "L65-5"], manque: (c) => sansCopro(c) || (!c.ex.coproprietaires.some((p) => p.tantiemes) && "La liste des copropriétaires n'indique pas les tantièmes.") || (!c.dossier.copro.tantiemes && "Indiquez le total des tantièmes du règlement, page Réglages."),
    executer: (c) => {
      const s = Math.round(c.ex.coproprietaires.reduce((x, p) => x + p.tantiemes, 0) * 100) / 100, t = c.dossier.copro.tantiemes;
      return s !== t ? [{ cle: "tantiemes", gravite: "majeure", titre: `Il ${s < t ? "manque" : "y a en trop"} ${pluriel(Math.abs(s - t), "tantième")} dans la répartition`, detail: `La liste totalise ${s.toLocaleString("fr-FR")} tantièmes. Le règlement de copropriété en prévoit ${t.toLocaleString("fr-FR")}. Chaque répartition est donc faussée.`, action: "Comparez la liste à l'état descriptif de division, lot par lot." }] : [];
    },
  },
  {
    code: "T02", famille: "coproprietaires", nom: "Les provisions appelées sont égales au budget voté", refs: ["L65-14-1", "D67-35"], manque: (c) => sansBudget(c) || (!appels(c) && "Il faut le grand livre avec le compte 701, ou les provisions appelées par copropriétaire."),
    executer: (c) => {
      const a = appels(c), e = a - c.budgetCourant;
      return Math.abs(e) > Math.max(500, c.budgetCourant * 0.002) ? [{ cle: "appels", gravite: Math.abs(e) > c.budgetCourant * 0.02 ? "majeure" : "mineure", enjeu: Math.abs(e), titre: `Provisions appelées ${e > 0 ? "supérieures" : "inférieures"} au budget de ${euros(Math.abs(e))}`, detail: `Appelé : ${euros(a)}. Voté : ${euros(c.budgetCourant)}.`, action: "Demandez la décision d'assemblée qui justifie cet écart." }] : [];
    },
  },
  {
    code: "T03", famille: "coproprietaires", nom: "Chacun paie selon ses tantièmes", refs: ["L65-10", "L65-14-1"], manque: (c) => sansCopro(c) || (!c.ex.coproprietaires.some((p) => p.appels) && "La liste des copropriétaires n'indique pas les provisions appelées."),
    executer: (c) => {
      const l = c.ex.coproprietaires.filter((p) => p.appels !== null && p.tantiemes), t = l.reduce((s, p) => s + p.tantiemes, 0), a = l.reduce((s, p) => s + p.appels!, 0);
      const f = l.filter((p) => Math.abs(p.appels! - (a * p.tantiemes) / t) > Math.max(1000, (a * p.tantiemes) / t * 0.05));
      return f.length ? [{ cle: "quote-part", gravite: "info", titre: `${pluriel(f.length, "copropriétaire")} hors de la répartition générale`, detail: `Écart de plus de 5 % avec une répartition aux seuls tantièmes généraux : ${f.slice(0, 8).map((p) => p.nom).join(", ")}${f.length > 8 ? "…" : ""}. Des clés spéciales (ascenseur, chauffage, bâtiment) peuvent l'expliquer.`, action: "Vérifiez avec les clés de répartition du règlement de copropriété." }] : [];
    },
  },
  {
    code: "T04", famille: "coproprietaires", nom: "Les impayés restent sous le seuil d'alerte", refs: ["L65-29-1 A", "L65-19-2"], manque: (c) => sansBudget(c) || (!c.ex.coproprietaires.some((p) => p.solde !== null) && "La liste des copropriétaires n'indique pas les soldes dus."),
    executer: (c) => {
      const l = c.ex.coproprietaires.filter((p) => (p.solde ?? 0) > 0), s = l.reduce((x, p) => x + p.solde!, 0), exigible = c.budgetCourant + cotisation(c), x = s / exigible;
      const seuil = c.dossier.copro.lotsPrincipaux > 200 ? 0.15 : 0.25, r: Brut[] = [];
      if (x >= seuil) r.push({ cle: "seuil", gravite: "critique", enjeu: s, titre: `Impayés : ${pourcent(x)} des sommes exigibles`, detail: `${euros(s)} sont dus. À partir de ${pourcent(seuil)} à la clôture, le syndic doit informer le conseil syndical et saisir le juge pour désigner un mandataire ad hoc.`, action: "Demandez au syndic la preuve de cette saisine." });
      else if (x >= 0.08) r.push({ cle: "seuil", gravite: "mineure", enjeu: s, titre: `Impayés : ${pourcent(x)} des sommes exigibles`, detail: `${euros(s)} sont dus par ${pluriel(l.length, "copropriétaire")}. Le seuil légal d'alerte est de ${pourcent(seuil)}.`, action: "Demandez l'état des relances et des procédures." });
      const annuel = c.budgetCourant / Math.max(1, c.ex.coproprietaires.length);
      for (const p of l) if (p.solde! > annuel * 0.75 && p.solde! > 50000) r.push({ cle: p.id, gravite: "majeure", enjeu: p.solde!, titre: `${p.nom} doit ${euros(p.solde!)}`, detail: `Lot ${p.lots || "non précisé"}. Après une mise en demeure restée sans effet pendant 30 jours, toutes les provisions de l'année deviennent exigibles. Une créance se prescrit par cinq ans.`, action: "Demandez la date de la mise en demeure et les suites données." });
      return r;
    },
  },
  {
    code: "T05", famille: "coproprietaires", nom: "L'avance de trésorerie ne dépasse pas un sixième du budget", refs: ["D67-35", "D67-45-1"], manque: (c) => sansPartieDouble(c) || sansBudget(c),
    executer: (c) => {
      const a = -c.solde("1031"), max = Math.floor(c.budgetCourant / 6);
      return a > max ? [{ cle: "avance", gravite: "majeure", enjeu: a - max, ecritures: c.ecritures.filter((e) => e.compte.startsWith("1031")), titre: `Avance de trésorerie trop élevée de ${euros(a - max)}`, detail: `Réserve constituée : ${euros(a)}. Maximum : un sixième du budget, soit ${euros(max)}.`, action: "Demandez le remboursement de l'excédent, sauf si l'assemblée a voté une avance temporaire distincte." }] : [];
    },
  },
];

/* ================= Obligations légales : questions auxquelles l'utilisateur répond */
export interface Question { id: string; question: string; aide: string; titre: string; detail: string; action: string; gravite: Gravite; refs: string[]; si?: (d: Dossier, ex: Exercice) => boolean }
const pro = (d: Dossier) => d.copro.syndicType === "professionnel";
const age = (d: Dossier, ex: Exercice) => (d.copro.anneeConstruction ? +ex.fin.slice(0, 4) - d.copro.anneeConstruction : 99);
export const QUESTIONS: Question[] = [
  { id: "compte-separe", question: "Le compte bancaire est-il ouvert au nom du syndicat des copropriétaires ?", aide: "Le titulaire est écrit en haut du relevé.", gravite: "critique", refs: ["L65-18"], titre: "Pas de compte bancaire séparé", detail: "Le compte doit être ouvert au nom du syndicat, sans fusion ni compensation avec un autre. Sinon, le mandat du syndic est nul de plein droit trois mois après sa désignation.", action: "Exigez par écrit un relevé d'identité bancaire au nom du syndicat." },
  { id: "delai-ag", question: "L'assemblée s'est-elle tenue dans les six mois après la clôture précédente ?", aide: "C'est l'assemblée appelée à voter le budget.", gravite: "majeure", refs: ["L65-14-1"], titre: "Assemblée tenue trop tard", detail: "L'assemblée appelée à voter le budget se réunit dans les six mois qui suivent le dernier jour de l'exercice précédent.", action: "Demandez la convocation de l'assemblée sans attendre." },
  { id: "comptes-votes", question: "Les comptes ont-ils été soumis au vote au cours des deux dernières années ?", aide: "Regardez les deux derniers procès-verbaux.", gravite: "critique", refs: ["L65-29-1 A"], titre: "Comptes non soumis au vote depuis deux ans", detail: "Sans vote sur les comptes depuis au moins deux ans, le juge peut être saisi pour désigner un mandataire ad hoc.", action: "Mettez le syndic en demeure de soumettre les comptes à l'assemblée." },
  { id: "annexes", question: "Les cinq annexes comptables étaient-elles jointes à la convocation ?", aide: "État financier, compte de gestion général, détail des charges, travaux, travaux non clôturés.", gravite: "majeure", refs: ["D67-11", "D05-8", "D05-10"], titre: "Annexes comptables absentes de la convocation", detail: "L'état financier et le compte de gestion général, avec le comparatif de l'année précédente, conditionnent la validité du vote des comptes.", action: "Demandez les annexes. Une décision se conteste dans les deux mois qui suivent la notification du procès-verbal." },
  { id: "pieces", question: "Avez-vous pu consulter les factures avant l'assemblée ?", aide: "Tout copropriétaire y a droit entre la convocation et l'assemblée.", gravite: "majeure", refs: ["L65-18-1", "L65-21"], titre: "Factures non consultables", detail: "Les pièces justificatives des charges sont tenues à la disposition de tous les copropriétaires entre la convocation et l'assemblée. Le conseil syndical peut en demander copie à tout moment.", action: "Écrivez au syndic. Au-delà d'un mois sans réponse au conseil syndical, des pénalités s'imputent sur ses honoraires." },
  { id: "releves", question: "Le syndic transmet-il les relevés bancaires au conseil syndical ?", aide: "Il doit le faire dès qu'il les reçoit.", gravite: "majeure", refs: ["L65-18", "D19-3"], titre: "Relevés bancaires non transmis", detail: "Le syndic met à disposition du conseil syndical une copie des relevés périodiques dès leur réception.", action: "Demandez les relevés par écrit au nom du conseil syndical." },
  { id: "contrat-type", question: "Le contrat du syndic suit-il le contrat type, avec la fiche d'information ?", aide: "Le contrat type est dans la base juridique, décret de 1967, annexe 1.", gravite: "majeure", refs: ["L65-18-1 A", "D67-29", "D67-Annexe 1"], titre: "Contrat de syndic non conforme au contrat type", detail: "Tout contrat de syndic respecte le contrat type. Un manquement expose à une amende allant jusqu'à 3 000 € pour une personne et 15 000 € pour une société.", action: "Demandez un contrat conforme. Vous pouvez signaler le manquement à la DGCCRF.", si: pro },
  { id: "concurrence", question: "Les contrats au-dessus du seuil voté ont-ils été mis en concurrence ?", aide: "Répondez « sans objet » si aucun contrat n'a dépassé le seuil.", gravite: "majeure", refs: ["L65-21", "D67-19-2"], titre: "Pas de mise en concurrence", detail: "Au-dessus du montant fixé par l'assemblée, plusieurs devis sont obligatoires.", action: "Demandez les devis et l'avis du conseil syndical." },
  { id: "consultation", question: "Le conseil syndical est-il consulté au-dessus du seuil voté ?", aide: "Son avis doit être joint à la convocation.", gravite: "mineure", refs: ["L65-21", "D67-11"], titre: "Conseil syndical non consulté", detail: "L'assemblée fixe un montant à partir duquel l'avis du conseil syndical est obligatoire.", action: "Faites respecter cette consultation avant chaque engagement." },
  { id: "immatriculation", question: "Le registre national des copropriétés a-t-il été mis à jour cette année ?", aide: "Consultable sur registre-coproprietes.gouv.fr.", gravite: "mineure", refs: ["CCH-L711-2", "CCH-R711-10", "CCH-L711-6"], titre: "Registre des copropriétés non mis à jour", detail: "Le syndic déclare les données financières dans les deux mois après l'assemblée qui approuve les comptes. Sans mise à jour, la copropriété ne peut pas recevoir de subventions publiques.", action: "Demandez la mise à jour. L'astreinte éventuelle est à la charge du syndic." },
  { id: "fiche", question: "La fiche synthétique a-t-elle été mise à jour cette année ?", aide: "Elle est remise à tout copropriétaire qui la demande.", gravite: "mineure", refs: ["L65-8-2"], titre: "Fiche synthétique absente ou périmée", detail: "Le syndic établit cette fiche et la met à jour chaque année.", action: "Demandez la fiche. Après un mois sans réponse, des pénalités s'imputent sur les honoraires du syndic." },
  { id: "carnet", question: "Le carnet d'entretien est-il tenu à jour ?", aide: "Il recense les travaux et les contrats de l'immeuble.", gravite: "mineure", refs: ["L65-18", "D67-33"], titre: "Carnet d'entretien non tenu", detail: "Le syndic tient ce carnet à jour et à la disposition des copropriétaires.", action: "Demandez à le consulter." },
  { id: "extranet", question: "Avez-vous un accès en ligne aux documents de la copropriété ?", aide: "Sauf si l'assemblée y a renoncé : répondez alors « sans objet ».", gravite: "mineure", refs: ["L65-18", "D19-1", "D19-3", "D67-33-1-1"], titre: "Pas d'accès en ligne aux documents", detail: "Un syndic professionnel propose un espace en ligne sécurisé, avec une liste minimale de documents.", action: "Demandez vos codes d'accès.", si: pro },
  { id: "assurance-rc", question: "Avez-vous vu l'attestation d'assurance de l'immeuble en cours de validité ?", aide: "Elle couvre au moins la responsabilité civile du syndicat.", gravite: "critique", refs: ["L65-9-1", "L65-18"], titre: "Assurance de l'immeuble non prouvée", detail: "Chaque syndicat de copropriétaires doit s'assurer contre les risques de responsabilité civile.", action: "Demandez l'attestation immédiatement." },
  { id: "plan-travaux", question: "Un projet de plan pluriannuel de travaux a-t-il été établi ?", aide: "Obligatoire pour l'habitation, quinze ans après la construction.", gravite: "majeure", refs: ["L65-14-2", "CCH-L731-1"], titre: "Pas de projet de plan pluriannuel de travaux", detail: "Il est obligatoire après quinze ans et s'actualise tous les dix ans. Un diagnostic technique global qui ne relève aucun besoin en dispense.", action: "Faites inscrire son élaboration à l'ordre du jour.", si: (d, ex) => age(d, ex) >= 15 },
];
export const questionsPour = (d: Dossier, ex: Exercice) => QUESTIONS.filter((q) => !q.si || q.si(d, ex));
export const REPONSES: [Reponse, string][] = [["oui", "Oui"], ["non", "Non"], ["sans-objet", "Sans objet"]];

const controleDe = (q: Question): Controle => ({
  code: `G-${q.id}`, famille: "gouvernance", nom: q.question, refs: q.refs, manque: (c) => !c.ex.reponses[q.id] && "Répondez à la question, page Contrôles.",
  executer: (c) => (c.ex.reponses[q.id] === "non" ? [{ cle: q.id, gravite: q.gravite, titre: q.titre, detail: q.detail, action: q.action }] : []),
});

/* ================= Calculs partagés */
const clotureAvant = (c: Contexte, id: string) => c.avant?.comptesBancaires.find((b) => b.id === id)?.cloture ?? null;
export function budgetParPoste(ex: Exercice): Map<string, number> {
  const m = new Map<string, number>();
  for (const b of ex.budget) if (estCourante(b.compte) && b.montant) { const p = posteDe(b.compte); m.set(p, (m.get(p) ?? 0) + b.montant); }
  return m;
}
function precedentParPoste(c: Contexte): Map<string, number> {
  const m = new Map<string, number>();
  if (c.avant?.ecritures.length) { for (const e of c.avant.ecritures) if (estCharge(e.compte)) m.set(posteDe(e.compte), (m.get(posteDe(e.compte)) ?? 0) + net(e)); }
  else for (const b of c.ex.budget) if (b.precedent && estCharge(b.compte)) m.set(posteDe(b.compte), (m.get(posteDe(b.compte)) ?? 0) + b.precedent);
  return m;
}
/** Cotisation de l'année au fonds de travaux : celle indiquée, sinon les appels crédités au compte 105. */
const cotisation = (c: Contexte) => c.ex.parametres.cotisationTravaux || c.ecritures.filter((e) => e.compte.startsWith("105") && !estANouveau(e)).reduce((s, e) => s + e.credit, 0);
const anciennete = (c: Contexte) => (c.dossier.copro.anneeConstruction ? +c.ex.fin.slice(0, 4) - c.dossier.copro.anneeConstruction : 0);
const appels = (c: Contexte) => -c.solde("701") || c.ex.coproprietaires.reduce((s, p) => s + (p.appels ?? 0), 0);

export function contexte(dossier: Dossier, ex: Exercice): Contexte {
  const ecritures = ex.ecritures, charges = ecritures.filter((e) => estCharge(e.compte) && !estANouveau(e));
  const partieDouble = ecritures.some((e) => e.compte.startsWith("4")) && ecritures.some((e) => e.credit > 0);
  const tresorerie = ecritures.some((e) => estTresorerie(e.compte) && !estANouveau(e));
  const factures = facturesDe(charges.length ? ecritures.filter((e) => !estANouveau(e)) : []);
  const croise = ex.mouvements.length > 0 && ecritures.length > 0;
  const trace = croise ? apparier(factures, ex.mouvements, { avant: 20, apres: 150, delaiSansIndice: 45, ecarts: true }, tresorerie ? undefined : ex) : null;
  const rapprochement = !croise ? null : tresorerie ? apparier(unitesTresorerie(ex), ex.mouvements, { avant: 15, apres: 180, delaiSansIndice: ex.parametres.delaiBanque, ecarts: true }, ex) : trace;
  const avant = dossier.exercices.filter((e) => e.fin < ex.debut).sort((a, b) => (a.fin < b.fin ? 1 : -1))[0];
  return {
    dossier, ex, ecritures, charges, factures, docs: dossier.pieces ?? [], justificatifs: associer(factures, dossier.pieces ?? []), partieDouble, tresorerie, trace, rapprochement,
    avant: avant && jours(avant.fin, ex.debut) < 40 ? avant : null,
    budgetCourant: [...budgetParPoste(ex).values()].reduce((s, v) => s + v, 0),
    solde: (p) => total(ecritures.filter((e) => e.compte.startsWith(p))),
  };
}

const RANG: Record<Gravite, number> = { critique: 0, majeure: 1, mineure: 2, info: 3 };
/** Une anomalie justifiée ou corrigée par le syndic est classée. Les autres restent à traiter. */
export const aTraiter = (ex: Exercice, k: Constat) => !["justifiee", "corrigee"].includes(ex.suivis[k.id]?.statut);

export function controler(dossier: Dossier, ex: Exercice): Bilan {
  const ctx = contexte(dossier, ex), constats: Constat[] = [];
  const parLigne = new Map(ctx.factures.flatMap((f) => { const l = ctx.justificatifs.get(f.id); return l ? f.ecritures.map((e) => [e.id, l.map((p) => p.id)] as const) : []; }));
  const controles = [...CONTROLES, ...questionsPour(dossier, ex).map(controleDe)].map((controle) => {
    const manque = controle.manque?.(ctx) || "";
    if (manque) return { controle, etat: "impossible" as const, manque, nombre: 0 };
    const trouves = controle.executer(ctx).map((b): Constat => ({ ...b, id: `${controle.code}:${b.cle}`, code: controle.code, famille: controle.famille, refs: controle.refs, ecritures: b.ecritures ?? [], banque: b.banque ?? [],
      pieces: [...new Set([...(b.pieces ?? []), ...(b.ecritures ?? []).slice(0, 40).flatMap((e) => parLigne.get(e.id) ?? [])])] }));
    constats.push(...trouves);
    const nombre = trouves.filter((k) => k.gravite !== "info" && aTraiter(ex, k)).length;
    return { controle, etat: nombre ? "constat" as const : "ok" as const, manque, nombre };
  });
  constats.sort((a, b) => RANG[a.gravite] - RANG[b.gravite] || (b.enjeu ?? 0) - (a.enjeu ?? 0));

  // Somme à justifier : une même écriture ou un même mouvement ne compte qu'une fois, dans l'anomalie la plus grave.
  const vus = new Set<string>();
  let enjeu = 0;
  for (const k of constats) {
    if (RANG[k.gravite] > 1 || !aTraiter(ex, k) || !k.enjeu) continue;
    const cles = [...k.ecritures, ...k.banque].map((x) => x.id);
    if (!cles.length || cles.some((i) => vus.has(i))) continue;
    cles.forEach((i) => vus.add(i));
    // Et une anomalie vue côté banque couvre aussi l'écriture qui lui est rapprochée.
    for (const m of k.banque) ctx.rapprochement?.parBanque.get(m.id)?.unites.forEach((u) => u.ecritures.forEach((e) => vus.add(e.id)));
    for (const e of k.ecritures) ctx.rapprochement?.parEcriture.get(e.id)?.banque.forEach((m) => vus.add(m.id));
    enjeu += k.enjeu;
  }
  return { ctx, constats, controles, enjeu, postes: postes(ctx, constats) };
}

function postes(c: Contexte, constats: Constat[]): Poste[] {
  const budget = budgetParPoste(c.ex), avant = precedentParPoste(c);
  const comptes = new Set([...c.charges.map((e) => posteDe(e.compte) || e.compte.slice(0, 3)), ...budget.keys(), ...avant.keys()]);
  return [...comptes].sort().map((compte) => {
    const ecritures = c.charges.filter((e) => (posteDe(e.compte) || e.compte.slice(0, 3)) === compte);
    const factures = c.factures.filter((f) => (posteDe(f.compte) || f.compte.slice(0, 3)) === compte).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const depense = factures.filter((f) => f.montant < 0), t = depense.reduce((s, f) => s - f.montant, 0);
    const lies = constats.filter((k) => k.poste === compte || k.ecritures.some((e) => ecritures.includes(e)));
    const ouverts = lies.filter((k) => aTraiter(c.ex, k));
    return {
      compte, nom: nomCompte(compte), ecritures, factures, realise: total(ecritures), budget: budget.get(compte) ?? null, precedent: avant.get(compte) ?? null,
      vuEnBanque: c.trace && t ? depense.filter((f) => c.trace!.parEcriture.has(f.id)).reduce((s, f) => s - f.montant, 0) / t : null, constats: lies,
      etat: !ecritures.length && !ouverts.length ? "vide" : ouverts.some((k) => RANG[k.gravite] < 2) ? "alerte" : ouverts.some((k) => k.gravite === "mineure") ? "attention" : "ok",
    };
  });
}
