// Compare deux exercices ou plus, qui ne se suivent pas forcément, et signale ce qui a changé de façon anormale.
import { toutAnalyser } from "./analyses.ts";
import { controler, FAMILLES, GRAVITES, type Bilan, type Famille, type Gravite } from "./controles.ts";
import { appliquer } from "./corrections.ts";
import { dejaComptee } from "./doublons.ts";
import { date, ecart, euros, jours, plusJours, pluriel } from "./format.ts";
import type { Dossier, Ecriture, Exercice } from "./modele.ts";
import { compteOfficiel, estCourante, nomCompte, posteDe } from "./plan.ts";
import { pluriannuel, type Case } from "./pluriannuel.ts";
import { cleTiers, ressemblance, tiersDe, type Facture } from "./rapprochement.ts";

/** a : l'exercice le plus ancien ; b : le plus récent. Les écritures servent de preuves. */
export interface Ecart { cle: string; gravite: Gravite; titre: string; detail: string; action: string; enjeu: number; a: Ecriture[]; b: Ecriture[] }
export interface PosteCompare { compte: string; nom: string; a: number; b: number; variation: number | null; ecrituresA: Ecriture[]; ecrituresB: Ecriture[]; gravite: Gravite | null }
/** nombres : anomalies d'un même contrôle dans chaque exercice, du plus ancien au plus récent ; null quand il n'a pas pu être fait. */
export interface ControleCompare { code: string; nom: string; famille: Famille; nombres: (number | null)[]; etat: "repetee" | "nouvelle" | "disparue" | "inconnue" }
export interface Comparaison {
  a: Exercice; b: Exercice; ecarts: Ecart[]; postes: PosteCompare[]; controles: ControleCompare[]; totalA: number; totalB: number;
  /** Variation totale, à durée égale. */
  variation: number | null; avertissements: string[];
}

/** Sous ces montants, en centimes, un changement n'est pas signalé. */
const MINIMUM = 10000, MINIMUM_FOURNISSEUR = 50000;
/** Un contrat se révise de quelques pour cent par an. Au-delà, la hausse du prix se justifie. */
const HAUSSE_CONTRAT = 0.1;
const CONTRATS = /^(611|612|613|614|616|621)/;

const somme = (l: Facture[]) => l.reduce((s, f) => s - f.montant, 0);
const lignes = (l: Facture[]) => l.flatMap((f) => f.ecritures);
const mediane = (l: number[]) => { const t = [...l].sort((x, y) => x - y), n = t.length >> 1; return t.length % 2 ? t[n] : (t[n - 1] + t[n]) / 2; };
/** Sans nom de fournisseur, le logiciel retient les premiers mots du libellé : on ne peut rien en conclure d'une année à l'autre. */
const fournisseurSur = (f: Facture) => { const e = f.ecritures[0]; return cleTiers(f.tiers) !== "" && (Boolean(e.tiers) || cleTiers(f.tiers) !== cleTiers(tiersDe({ ...e, tiers: "" }))); };

interface Fournisseur { nom: string; a: Facture[]; b: Facture[] }
function fournisseurs(a: Facture[], b: Facture[]): Fournisseur[] {
  const r: Fournisseur[] = [], parCle = new Map<string, Fournisseur>();
  for (const [cote, l] of [["a", a], ["b", b]] as const) for (const f of l) {
    const cle = cleTiers(f.tiers);
    // Plus de la moitié des mots : « Cabinet Orvalis » et « Cabinet Martin » restent deux fournisseurs.
    let g = parCle.get(cle) ?? r.find((x) => ressemblance(x.nom, f.tiers) > 0.5);
    if (!g) r.push((g = { nom: f.tiers, a: [], b: [] }));
    parCle.set(cle, g); g[cote].push(f);
  }
  return r;
}

const rang = (g: Gravite) => GRAVITES.findIndex(([k]) => k === g);
const parImportance = (p: Ecart, q: Ecart) => rang(p.gravite) - rang(q.gravite) || q.enjeu - p.enjeu;
const factureDouble = (p: Facture, f: Facture): Ecart => ({
  cle: `facture-${f.id}`, gravite: "critique", enjeu: -f.montant, a: p.ecritures, b: f.ecritures, titre: `Facture comptée dans les deux exercices : ${f.tiers || f.ecritures[0].libelle}, ${euros(-f.montant)}`,
  detail: `Elle figure le ${date(p.date)}${p.piece ? `, pièce ${p.piece}` : ""}, puis le ${date(f.date)}${f.piece ? `, pièce ${f.piece}` : ""}.`, action: "Faites annuler la seconde écriture si la facture est bien la même.",
});

/** bilan : pour reprendre des contrôles déjà faits. */
export function comparer(dossier: Dossier, x: Exercice, y: Exercice, nom: (e: Exercice) => string, bilan: (e: Exercice) => Bilan = (e) => controler(dossier, e)): Comparaison {
  const [a, b] = x.debut <= y.debut ? [x, y] : [y, x], A = bilan(a), B = bilan(b);
  const dureeA = jours(a.debut, a.fin) + 1, dureeB = jours(b.debut, b.fin) + 1, memeDuree = Math.abs(dureeA - dureeB) <= 15;
  /** Ramène un montant de l'ancien exercice à la durée du nouveau. */
  const ramener = (v: number) => (memeDuree ? v : (v * dureeB) / dureeA);
  const varier = (va: number, vb: number) => (va > 0 ? vb / ramener(va) - 1 : null);
  const na = nom(a), nb = nom(b), tolerance = b.parametres.toleranceAnnuelle / 100, ecarts: Ecart[] = [];

  /* ---- postes de charges */
  const pa = new Map(A.postes.map((p) => [p.compte, p])), pb = new Map(B.postes.map((p) => [p.compte, p]));
  const apparus = new Set<string>(), disparus = new Set<string>();
  const postes = [...new Set([...pa.keys(), ...pb.keys()])].sort().flatMap((compte): PosteCompare[] => {
    const ecrituresA = pa.get(compte)?.ecritures ?? [], ecrituresB = pb.get(compte)?.ecritures ?? [];
    if (!ecrituresA.length && !ecrituresB.length) return [];
    const va = pa.get(compte)?.realise ?? 0, vb = pb.get(compte)?.realise ?? 0, variation = varier(va, vb), n = nomCompte(compte), diff = vb - ramener(va);
    const p: PosteCompare = { compte, nom: n, a: va, b: vb, variation, ecrituresA, ecrituresB, gravite: null };
    const signaler = (gravite: Gravite, titre: string, detail: string, action: string) => { p.gravite = gravite; ecarts.push({ cle: `poste-${compte}`, gravite, titre, detail, action, enjeu: Math.abs(diff), a: ecrituresA, b: ecrituresB }); };
    // Les travaux votés changent chaque année : ils sont montrés, pas signalés.
    if (!a.ecritures.length || !b.ecritures.length || !estCourante(compte)) return [p];
    const montants = `${na} : ${euros(va)}. ${nb} : ${euros(vb)}.`;
    if (va <= 0 && vb >= MINIMUM) { apparus.add(compte); signaler("mineure", `Nouvelle dépense : ${n}, ${euros(vb)}`, `Ce poste n'avait aucune dépense. ${montants}`, "Demandez à quoi correspond cette dépense et si l'assemblée l'a votée."); }
    else if (va >= MINIMUM && vb <= 0) { disparus.add(compte); signaler("mineure", `Plus aucune dépense : ${n}`, `${montants} Une facture manque peut-être, ou elle est classée ailleurs.`, "Vérifiez si le contrat a pris fin ou si des factures n'ont pas été comptées."); }
    else if (variation !== null && Math.abs(variation) > tolerance && Math.abs(diff) >= MINIMUM) {
      if (variation > 0) signaler(variation > 0.5 && diff >= 50000 ? "majeure" : "mineure", `${n} : ${ecart(variation)}`, `${montants} Hausse de ${euros(diff)}${memeDuree ? "" : " à durée égale"}.`, "Demandez la cause : prix, quantité ou dépense inhabituelle.");
      else signaler("info", `${n} : ${ecart(variation)}`, `${montants} Une facture manque peut-être.`, "Vérifiez que toutes les factures sont comptées.");
    }
    return [p];
  });

  if (a.ecritures.length && b.ecritures.length) {
    /* ---- factures présentes dans les deux exercices */
    const fa = A.ctx.factures.filter((f) => f.montant < 0), fb = B.ctx.factures.filter((f) => f.montant < 0);
    for (const f of fb) {
      const p = dejaComptee(fa, f);
      if (p) ecarts.push(factureDouble(p, f));
    }

    /* ---- fournisseurs */
    const suivies = (l: Facture[]) => l.filter((f) => estCourante(f.compte) && fournisseurSur(f));
    const seuil = b.parametres.seuilConcurrence || 300000;
    for (const g of fournisseurs(suivies(fa), suivies(fb))) {
      const ta = somme(g.a), tb = somme(g.b), cle = cleTiers(g.nom);
      const ajouter = (c: string, gravite: Gravite, enjeu: number, titre: string, detail: string, action: string, l = g) => ecarts.push({ cle: `${c}-${cle}`, gravite, enjeu, titre, detail, action, a: lignes(l.a), b: lignes(l.b) });
      if (!g.a.length) {
        // Déjà dit par le poste quand tout le fournisseur s'y trouve.
        if (tb >= MINIMUM_FOURNISSEUR && !g.b.every((f) => apparus.has(posteDe(f.compte)))) ajouter("nouveau", tb >= seuil ? "mineure" : "info", tb, `Nouveau fournisseur : ${g.nom}, ${euros(tb)}`, `${nb} : ${pluriel(g.b.length, "facture")}. ${na} : aucune.`, "Demandez le devis ou le contrat, et vérifiez la mise en concurrence si elle était obligatoire.");
        continue;
      }
      if (!g.b.length) {
        if ((ta >= MINIMUM_FOURNISSEUR || g.a.length >= 3) && !g.a.every((f) => disparus.has(posteDe(f.compte)))) ajouter("parti", g.a.length >= 3 ? "mineure" : "info", ta, `Fournisseur absent : ${g.nom}`, `${na} : ${pluriel(g.a.length, "facture")} pour ${euros(ta)}. ${nb} : aucune.`, "Vérifiez si le contrat a pris fin ou si des factures n'ont pas été comptées.");
        continue;
      }
      for (const compte of new Set(g.b.map((f) => compteOfficiel(f.compte)))) {
        if (!CONTRATS.test(compte)) continue;
        const l: Fournisseur = { nom: g.nom, a: g.a.filter((f) => compteOfficiel(f.compte) === compte), b: g.b.filter((f) => compteOfficiel(f.compte) === compte) };
        if (!l.a.length) continue;
        const ma = mediane(l.a.map((f) => -f.montant)), mb = mediane(l.b.map((f) => -f.montant)), trop = l.b.length - Math.round(ramener(l.a.length));
        // Un contrat passé du trimestre au mois donne plus de factures, plus petites : on ne signale que ce qui coûte plus.
        const surcout = somme(l.b) - ramener(somme(l.a));
        if (l.a.length >= 3 && trop > 0 && mb >= ma * 0.85 && surcout > 0) ajouter(`nombre-${compte}`, "majeure", Math.round(trop * mb), `${g.nom} : ${pluriel(trop, "facture")} de plus`, `${nomCompte(compte)}. ${na} : ${pluriel(l.a.length, "facture")}. ${nb} : ${l.b.length}, d'un montant habituel de ${euros(mb)}.`, "Vérifiez qu'aucune échéance n'est facturée deux fois.", l);
        if (mb / ma - 1 > HAUSSE_CONTRAT && surcout >= 5000) ajouter(`prix-${compte}`, "mineure", Math.round(surcout), `${g.nom} : prix en hausse de ${ecart(mb / ma - 1).replace("+", "")}`, `${nomCompte(compte)} : la facture habituelle passe de ${euros(ma)} à ${euros(mb)}. Coût supplémentaire : ${euros(surcout)}.`, "Comparez avec la clause de révision du contrat ou la décision d'assemblée.", l);
      }
    }
  }

  /* ---- impayés des copropriétaires */
  const du = (e: Exercice) => e.coproprietaires.reduce((s, p) => s + Math.max(0, p.solde ?? 0), 0), connus = (e: Exercice) => e.coproprietaires.some((p) => p.solde !== null);
  if (connus(a) && connus(b) && du(b) - du(a) >= MINIMUM_FOURNISSEUR && du(b) > du(a) * (1 + tolerance)) ecarts.push({
    cle: "impayes", gravite: "mineure", enjeu: du(b) - du(a), a: [], b: [], titre: `Impayés des copropriétaires en hausse de ${euros(du(b) - du(a))}`,
    detail: `${na} : ${euros(du(a))} dus. ${nb} : ${euros(du(b))} dus.`, action: "Demandez au syndic les relances envoyées et les procédures engagées.",
  });

  ecarts.sort(parImportance);
  const totalA = postes.reduce((s, p) => s + p.a, 0), totalB = postes.reduce((s, p) => s + p.b, 0);
  return { a, b, ecarts, postes, controles: controles([A, B]), totalA, totalB, variation: varier(totalA, totalB), avertissements: avertir([a, b], nom) };
}

/** Les anomalies classées comptent aussi : une erreur corrigée une année et revenue ensuite est une répétition. */
function controles(l: Bilan[]): ControleCompare[] {
  const compter = (x: Bilan, code: string) => { const c = x.controles.find((k) => k.controle.code === code); return !c || c.etat === "impossible" ? null : x.constats.filter((k) => k.code === code && k.gravite !== "info").length; };
  const tous = new Map(l.flatMap((b) => b.controles).map((c) => [c.controle.code, c.controle])), ordre = { repetee: 0, nouvelle: 1, inconnue: 2, disparue: 3 };
  const rangFamille = (f: Famille) => FAMILLES.findIndex(([k]) => k === f);
  return [...tous.values()].flatMap((c): ControleCompare[] => {
    const nombres = l.map((b) => compter(b, c.code)), avec = nombres.filter(Boolean).length;
    if (!avec) return [];
    return [{ code: c.code, nom: c.nom, famille: c.famille, nombres, etat: avec > 1 ? "repetee" : nombres.includes(null) ? "inconnue" : nombres.at(-1) ? "nouvelle" : "disparue" }];
  }).sort((x, y) => ordre[x.etat] - ordre[y.etat] || rangFamille(x.famille) - rangFamille(y.famille));
}

/** Ce qui peut fausser la comparaison. */
function avertir(l: Exercice[], nom: (e: Exercice) => string): string[] {
  const r: string[] = [], durees = l.map((e) => jours(e.debut, e.fin));
  if (Math.max(...durees) - Math.min(...durees) > 15) r.push("Les exercices n'ont pas tous la même durée. Les évolutions en % sont calculées à durée égale.");
  for (const e of l) {
    const fin = e.ecritures.reduce((m, x) => (x.date > m ? x.date : m), "");
    if (fin && fin < plusJours(e.fin, -60)) r.push(`${nom(e)} : les comptes importés s'arrêtent au ${date(fin)}. Les écarts peuvent venir de là.`);
  }
  return r;
}

/* ================= Plusieurs exercices, corrections comprises */
/** Écart entre deux des exercices choisis. Les écritures sont celles des comptes corrigés. */
export interface EcartEntre extends Ecart { de: Exercice; vers: Exercice }
/** syndic : montant d'origine ; montant : après correction. */
export interface CasePoste { syndic: number; montant: number; evolution: number | null; anormal: boolean }
export interface PosteMulti { compte: string; nom: string; courante: boolean; cases: CasePoste[]; totale: number | null }
export interface Multi { exercices: Exercice[]; /** Exercices choisis, mais sans comptes. */ vides: Exercice[]; ecarts: EcartEntre[]; postes: PosteMulti[]; total: CasePoste[]; controles: ControleCompare[]; avertissements: string[] }

/**
 * Compare chaque exercice choisi au précédent de la sélection, et cherche les factures répétées entre tous.
 * Les montants tiennent compte des corrections ; les contrôles, eux, portent toujours sur les comptes du syndic.
 */
export function comparerPlusieurs(dossier: Dossier, ids: string[], nom: (e: Exercice) => string): Multi {
  const corrige = appliquer(dossier), avant = toutAnalyser(dossier), apres = toutAnalyser(corrige);
  const choisis = avant.bilans.filter((b) => ids.includes(b.ctx.ex.id)), A = choisis.filter((b) => b.ctx.ex.ecritures.length), exercices = A.map((b) => b.ctx.ex);
  const bilan = (e: Exercice) => apres.bilans.find((b) => b.ctx.ex.id === e.id)!, B = exercices.map(bilan), depenses = B.map((b) => b.ctx.factures.filter((f) => f.montant < 0));

  const ecarts: EcartEntre[] = [], repetees = new Set<string>();
  exercices.forEach((vers, j) => {
    // Du plus proche au plus ancien : une facture présente dans trois exercices est signalée une fois par exercice en trop.
    for (let i = j - 1; i >= 0; i--) {
      const de = exercices[i], l = i === j - 1 ? comparer(corrige, B[i].ctx.ex, B[j].ctx.ex, nom, bilan).ecarts : depenses[j].flatMap((f) => { const p = dejaComptee(depenses[i], f); return p ? [factureDouble(p, f)] : []; });
      for (const e of l) {
        if (e.cle.startsWith("facture-")) { const k = `${vers.id}|${e.cle}`; if (repetees.has(k)) continue; repetees.add(k); }
        ecarts.push({ ...e, cle: `${de.id}|${vers.id}|${e.cle}`, de, vers });
      }
    }
  });
  ecarts.sort(parImportance);

  // Un exercice dont toutes les charges sont annulées ou déplacées disparaît du calcul : il vaut zéro.
  const pa = pluriannuel(A, avant.fiches, 0), pb = pluriannuel(B, apres.fiches, 0);
  const croiser = (s: Case[] = [], c: Case[] = []) => exercices.map((e): CasePoste => {
    const k = c[pb.exercices.findIndex((x) => x.id === e.id)];
    return { syndic: s[pa.exercices.indexOf(e)]?.montant ?? 0, montant: k?.montant ?? 0, evolution: k?.evolution ?? null, anormal: k?.anormal ?? false };
  });
  const lignes = new Map([...pa.postes, ...pb.postes].map((p) => [p.compte, p]));
  const postes = [...lignes.values()].sort((x, y) => (x.compte < y.compte ? -1 : 1)).map((p): PosteMulti => {
    const s = pa.postes.find((x) => x.compte === p.compte), c = pb.postes.find((x) => x.compte === p.compte);
    return { compte: p.compte, nom: p.nom, courante: p.courante, cases: croiser(s?.cases, c?.cases), totale: c?.totale ?? null };
  });
  return { exercices, vides: choisis.map((b) => b.ctx.ex).filter((e) => !e.ecritures.length), ecarts, postes, total: croiser(pa.total, pb.total), controles: controles(A), avertissements: exercices.length ? avertir(exercices, nom) : [] };
}
