// Mesure des contrôles : chaque facture est doublée puis supprimée, et chaque cas légitime doit rester muet.
import test from "node:test";
import assert from "node:assert/strict";
import { controler } from "../src/controles.ts";
import { numerosAbsents, trous } from "../src/doublons.ts";
import { comptesPropres, dossierExemple } from "../src/exemple.ts";
import { plusJours } from "../src/format.ts";
import { COPRO, nouvelExercice, type Dossier, type Ecriture, type Exercice } from "../src/modele.ts";
import { pointer } from "../src/pointage.ts";
import { facturesDe } from "../src/rapprochement.ts";

const constats = (d: Dossier) => controler(d, d.exercices.at(-1)!).constats.filter((k) => k.gravite !== "info");
const propres = new Set(constats(comptesPropres()).map((k) => k.id));
const modifier = (f: (ex: Exercice) => void) => { const d = comptesPropres(); f(d.exercices[1]); return constats(d).filter((k) => !propres.has(k.id)).map((k) => k.code); };
const ref = comptesPropres().exercices[1].ecritures;
const pieces = [...new Set(ref.filter((e) => e.compte.startsWith("6")).map((e) => e.piece))];
const achat = (ex: Exercice, p: string) => ex.ecritures.filter((e) => e.piece === p && e.journal === "ACH");
const copier = (l: Ecriture[], delai: number, f: (e: Ecriture) => Partial<Ecriture> = () => ({})) => l.map((e, i) => ({ ...e, id: `${e.id}-copie${i}`, date: plusJours(e.date, delai), ...f(e) }));
const sansBanque = (ex: Exercice, p: string) => {
  const s = ex.ecritures.find((e) => e.piece === p && e.compte === "512")!;
  ex.mouvements.splice(ex.mouvements.findIndex((m) => m.montant === -s.credit && m.libelle.includes(p)), 1); ex.comptesBancaires[0].cloture! += s.credit;
};

test("comptes propres : aucun double, aucune écriture manquante", () => {
  assert.deepEqual([...propres].filter((i) => /^(C|B0[1-6]|B10|P04|P09|P11)/.test(i)), []);
});

const DOUBLES: [string, number, (e: Ecriture) => Partial<Ecriture>][] = [
  ["même pièce", 20, () => ({})],
  ["pièce écrite autrement", 20, (e) => ({ piece: `FA-${e.piece.replace(/(\d{4})/, "$1/")}` })],
  ["autre numéro de pièce", 8, () => ({ piece: "INT9000" })],
  ["autre numéro, deux mois et demi plus tard", 75, () => ({ piece: "INT9000" })],
  ["fournisseur écrit autrement", 8, (e) => ({ tiers: `Sté ${e.tiers.split(" ").reverse().join(" ")}` })],
  ["montant différent", 8, (e) => ({ debit: Math.round(e.debit * 1.1), credit: Math.round(e.credit * 1.1) })],
  ["autre compte de charges", 0, (e) => (e.compte.startsWith("6") ? { compte: "606" } : {})],
];
for (const [nom, delai, f] of DOUBLES) test(`chaque facture doublée est vue : ${nom}`, () => {
  for (const p of pieces) assert.ok(modifier((ex) => ex.ecritures.push(...copier(achat(ex, p), delai, f))).some((c) => c === "C07" || c === "C13"), p);
});

test("chaque facture ou paiement absent des comptes est vu", () => {
  for (const p of pieces) {
    assert.ok(modifier((ex) => { ex.ecritures = ex.ecritures.filter((e) => e.piece !== p); }).includes("B01"), `tout ${p}`);
    assert.ok(modifier((ex) => { const l = achat(ex, p); ex.ecritures = ex.ecritures.filter((e) => !l.includes(e)); }).includes("C11"), `facture ${p}`);
    assert.ok(modifier((ex) => { const l = achat(ex, p); ex.ecritures = ex.ecritures.filter((e) => e.piece !== p || l.includes(e)); }).includes("B01"), `paiement ${p}`);
  }
});

test("une facture jamais payée, ou absente partout, est vue", () => {
  for (const p of pieces.filter((x) => ref.find((e) => e.piece === x)!.date < "2025-09-30"))
    assert.ok(modifier((ex) => { sansBanque(ex, p); const l = achat(ex, p); ex.ecritures = ex.ecritures.filter((e) => e.piece !== p || l.includes(e)); }).includes("C14"), p);
  for (const p of pieces.filter((x) => /^(NS|LH|VE|AV|CO\d+-\d)/.test(x)))
    assert.ok(modifier((ex) => { sansBanque(ex, p); ex.ecritures = ex.ecritures.filter((e) => e.piece !== p); }).includes("P11"), p);
});

test("chaque appel de fonds oublié ou doublé est vu", () => {
  for (const p of new Set(ref.filter((e) => e.journal === "APF").map((e) => e.piece))) {
    assert.ok(modifier((ex) => { ex.ecritures = ex.ecritures.filter((e) => e.piece !== p); }).includes("C15"), p);
    assert.ok(modifier((ex) => ex.ecritures.push(...copier(ex.ecritures.filter((e) => e.piece === p), 3))).includes("C15"), p);
  }
});

/* ---- situations légitimes */
let n = 0;
const ecr = (p: Partial<Ecriture>): Ecriture => ({ id: `e${n++}`, date: "2025-03-10", compte: "615", nomCompte: "", journal: "ACH", piece: `P${n}`, libelle: "Réparation porte", tiers: "Durand", debit: 10000, credit: 0, ...p });
const codes = (ecritures: Ecriture[], avant?: Ecriture[]) => constats({ id: "d", copro: COPRO, exercices: [...(avant ? [nouvelExercice("2024-01-01", "2024-12-31", { ecritures: avant })] : []), nouvelExercice("2025-01-01", "2025-12-31", { ecritures })] }).map((k) => k.code).filter((c) => /^(C07|C1[1-7]|P04|P11)$/.test(c));
const mois = (i: number, j = "05") => `2025-${String(i).padStart(2, "0")}-${j}`;
const douze = Array.from({ length: 12 }, (_, i) => i + 1);

test("pas de fausse alerte : contrat mensuel au libellé toujours identique", () => {
  const contrat = douze.map((i) => ecr({ compte: "611", tiers: "Netclair", libelle: "Nettoyage", date: mois(i), piece: `F${100 + i * 7}` }));
  assert.deepEqual(codes(contrat), []);
  assert.deepEqual(codes([...contrat, ecr({ ...contrat[4], id: "x", date: "2025-05-12", piece: "F900" })]).includes("C07"), true);
});
test("pas de fausse alerte : double annulé par un avoir", () => {
  const f = ecr({ piece: "F118" }), double = ecr({ piece: "F118", date: "2025-03-25" });
  assert.deepEqual(codes([f, double]), ["C07"]);
  assert.deepEqual(codes([f, double, ecr({ piece: "AV12", date: "2025-04-02", libelle: "Avoir", debit: 0, credit: 10000 })]), []);
});
test("pas de fausse alerte : deux interventions distinctes au même prix, facture ventilée, acomptes", () => {
  assert.deepEqual(codes([ecr({ libelle: "Dégorgement cave", date: "2025-02-03" }), ecr({ libelle: "Remplacement serrure", date: "2025-02-20" })]), []);
  assert.deepEqual(codes([ecr({ piece: "F7", debit: 6000 }), ecr({ piece: "F7", debit: 4000, compte: "614" })]), []);
  assert.deepEqual(codes([ecr({ piece: "D77", debit: 3000, libelle: "Acompte porte" }), ecr({ piece: "D77", debit: 7000, date: "2025-05-10", libelle: "Solde porte" })]), []);
});
test("pas de fausse alerte : contrat commencé en cours d'année", () => {
  assert.deepEqual(codes(douze.slice(5).map((i) => ecr({ compte: "611", tiers: "Netclair", libelle: `Nettoyage ${i}/2025`, date: mois(i) }))), []);
});
test("pas de fausse alerte : règlement groupé de deux factures", () => {
  const dette = (p: Partial<Ecriture>) => ecr({ compte: "401", debit: 0, ...p });
  assert.deepEqual(codes([ecr({ piece: "A1", debit: 10000 }), dette({ piece: "A1", credit: 10000 }), ecr({ piece: "A2", debit: 5000, libelle: "Clé" }), dette({ piece: "A2", credit: 5000 }), dette({ piece: "R1", debit: 15000, credit: 0, date: "2025-04-01", libelle: "Règlement" }), ecr({ compte: "512", piece: "R1", debit: 0, credit: 15000, date: "2025-04-01", libelle: "Règlement" })]), []);
});
test("pas de fausse alerte : deux lots identiques pour un même copropriétaire", () => {
  const appel = (m: number, nom: string, k: number) => [ecr({ compte: "4501", tiers: nom, piece: `AF${m}${nom}`, date: mois(m, "02"), debit: 10000, libelle: `Lot ${k}` }), ecr({ compte: "701", tiers: "", piece: `AF${m}${nom}`, date: mois(m, "02"), debit: 0, credit: 10000 })];
  const l = [1, 4, 7, 10].flatMap((m) => ["Adam", "Bertin", "Carlier", "Delmas"].flatMap((nom) => [...appel(m, nom, 1), ...(nom === "Adam" ? appel(m, nom, 2) : [])]));
  assert.deepEqual(codes(l), []);
});

test("facture déjà comptée l'exercice précédent", () => {
  const f = ecr({ piece: "DP2024-77", date: "2024-12-20" });
  assert.deepEqual(codes([ecr({ piece: "DP2024-77", date: "2025-01-15" })], [f]), ["C17"]);
  assert.deepEqual(codes([ecr({ piece: "DP2025-03", date: "2025-12-20" })], [f]), []);
});

test("numérotation interne : les numéros absents sont nommés", () => {
  const l = douze.concat([13, 14, 15]).filter((i) => i !== 6 && i !== 11).map((i) => ecr({ piece: `ACH-${String(i).padStart(3, "0")}`, tiers: ["Durand", "Martin", "Petit"][i % 3], debit: 1000 * i }));
  assert.deepEqual(numerosAbsents(facturesDe(l)), [{ prefixe: "ACH-", absents: ["ACH-006", "ACH-011"] }]);
});

test("trous d'une série", () => {
  assert.deepEqual(trous([mois(1), mois(2), mois(3), mois(5), mois(6)], "2025-01-01", "2025-06-30", [])!.manquants.map((x) => x.slice(0, 7)), ["2025-04"]);
  assert.equal(trous([mois(1), mois(2)], "2025-01-01", "2025-12-31", []), null);
});

test("pointage : chaque facture et chaque sortie d'argent a un résultat", () => {
  const d = dossierExemple(), p = pointer(controler(d, d.exercices[1]));
  assert.equal(p.factures.length, controler(d, d.exercices[1]).ctx.factures.length);
  assert.equal(p.factures.filter((x) => x.double).length, 4); // deux factures et leurs copies
  assert.equal(p.sorties.filter((x) => !x.ecrite).length, 1); // le virement au syndic
  assert.deepEqual(p.doubles.map((k) => k.code).sort(), ["C07", "C07", "P04"]);
  assert.deepEqual(p.manques.map((k) => k.code).sort(), ["B01", "B02"]);
  const q = pointer(controler(comptesPropres(), comptesPropres().exercices[1]));
  assert.equal(q.factures.filter((x) => !x.verifiee).length, 0);
  assert.equal(q.sorties.length, 0);
});
test("pas de fausse alerte : mois différents saisis le même jour, acompte puis solde", () => {
  const l = (libelle: string, p: Partial<Ecriture> = {}) => ecr({ compte: "621", tiers: "Cabinet Mari", piece: "", libelle, ...p });
  assert.equal(codes(["JUILLET 2025", "AOÛT 2025", "SEPTEMBRE 2025"].map((m) => l(`CABINET MARI - HONORAIRES ${m}`))).includes("C07"), false);
  assert.equal(codes([l("MARTIN TP - ACPTE TVX", { compte: "671" }), l("MARTIN TP - SOLDE TVX", { compte: "671" })]).includes("C07"), false);
  assert.equal(codes([l("CABINET MARI - HONORAIRES JUILLET 2025"), l("CABINET MARI - HONORAIRES JUILLET 2025")]).includes("C07"), true);
});
