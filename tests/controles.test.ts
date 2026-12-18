import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONTROLES, controler, QUESTIONS } from "../src/controles.ts";
import { dossierExemple } from "../src/exemple.ts";
import { COPRO, nouvelExercice, valider, type Dossier, type Ecriture, type Exercice, type Mouvement } from "../src/modele.ts";
import { compteOfficiel, normaliserCompte, PLAN, posteDe } from "../src/plan.ts";
import { ressemblance } from "../src/rapprochement.ts";

const droit = JSON.parse(readFileSync(new URL("../src/droit.json", import.meta.url), "utf8")) as { articles: { pre: string; num: string; texte: string }[] };
let n = 0;
const ecr = (p: Partial<Ecriture>): Ecriture => ({ id: `e${n++}`, date: "2025-03-10", compte: "615", nomCompte: "", journal: "ACH", piece: `P${n}`, libelle: "Réparation porte", tiers: "Durand", debit: 10000, credit: 0, ...p });
const mvt = (p: Partial<Mouvement>): Mouvement => ({ id: `b${n++}`, compteId: "courant", date: "2025-03-15", libelle: "VIR DURAND", montant: -10000, solde: null, ...p });
const dossier = (p: Partial<Exercice>): Dossier => ({ id: "d", copro: { ...COPRO, syndic: "Cabinet Orvalis" }, exercices: [nouvelExercice("2025-01-01", "2025-12-31", p)] });
const codes = (d: Dossier) => controler(d, d.exercices.at(-1)!).constats.map((c) => c.code);
const constats = (d: Dossier, code: string) => controler(d, d.exercices.at(-1)!).constats.filter((c) => c.code === code);

test("chaque référence juridique existe dans la base officielle", () => {
  const connus = new Set(droit.articles.map((a) => `${a.pre}-${a.num}`));
  for (const x of [...CONTROLES, ...QUESTIONS]) for (const r of x.refs) assert.ok(connus.has(r), r);
});

test("le plan comptable est celui de l'arrêté", () => {
  const texte = droit.articles.find((a) => a.pre === "A05" && a.num === "7")!.texte.replace(/(\d{2,3})-(\d)/g, "$1$2");
  const officiels = new Set([...texte.matchAll(/^(\d{2,4}) (?!\(Supprimé)/gm)].map((m) => m[1]));
  for (const c of Object.keys(PLAN)) assert.ok(officiels.has(c) , `${c} absent de l'arrêté`);
  for (const c of officiels) assert.ok(PLAN[c] || c.startsWith("12") || c.startsWith("706"), `${c} manquant`);
  assert.equal(compteOfficiel(normaliserCompte("450-1")), "4501");
  assert.equal(posteDe("6211000"), "621");
});

test("les chiffres légaux du code sont ceux des textes", () => {
  const t = (p: string, num: string) => droit.articles.find((a) => a.pre === p && a.num === num)!.texte;
  assert.match(t("D20", "1"), /380 € TTC/);
  assert.match(t("L65", "14-2-1"), /2,5 %[^]*5 % du budget/);
  assert.match(t("L65", "29-1 A"), /25 %[^]*deux cents lots[^]*15 %/);
  assert.match(t("D67", "35"), /1\/6 du montant du budget/);
});

test("exemple : toutes les anomalies glissées sont trouvées", () => {
  const d = dossierExemple(), b = controler(d, d.exercices[1]);
  const trouve = (code: string, r: RegExp) => assert.ok(b.constats.some((c) => c.code === code && r.test(c.titre)), `${code} ${r}\n${b.constats.filter((c) => c.code === code).map((c) => c.titre).join("\n")}`);
  trouve("C01", /27,00/); trouve("C02", /OD2025-7/); trouve("C04", /2024/); trouve("C06", /412,50/); trouve("C07", /deux fois : Durand Plomberie, 648/);
  trouve("C09", /472.*320/); trouve("B01", /syndic.*1.250/); trouve("B02", /Ascenseurs Verval/); trouve("B03", /Serrurerie Blanchet.*270/);
  trouve("B09", /37,40/); trouve("P01", /Électricité/); trouve("P04", /Netclair.*13/); trouve("P06", /toiture/); trouve("P07", /Etancheo/);
  trouve("S01", /480/); trouve("S03", /456/); trouve("S04", /48/); trouve("F01", /trop faible/); trouve("F03", /3.000/); trouve("T01", /15/); trouve("T04", /Lambert/); trouve("G-immatriculation", /Registre/);
});

test("exemple : pas de fausse alerte bancaire", () => {
  const d = dossierExemple(), b = controler(d, d.exercices[1]);
  assert.deepEqual(b.constats.filter((c) => c.code === "B01").map((c) => c.enjeu), [125000]);
  assert.deepEqual(b.constats.filter((c) => c.code === "B02" && c.gravite !== "info").map((c) => c.enjeu), [84500]);
  assert.equal(b.constats.filter((c) => c.code === "B03").length, 1);
  assert.equal(b.constats.filter((c) => c.code === "C11" || c.code === "C10" || c.code === "B06" || c.code === "B10").length, 0);
  assert.equal(b.constats.filter((c) => c.code === "C07").length, 2);
  // Chaque paiement du doublon va à sa facture, dans l'ordre.
  const durand = b.ctx.factures.filter((f) => f.piece === "DP2025-118").map((f) => [f.date, b.ctx.trace!.parEcriture.get(f.id)!.banque[0].date]);
  assert.deepEqual(durand, [["2025-05-26", "2025-06-08"], ["2025-06-16", "2025-06-29"]]);
  // L'écart de clôture s'explique entièrement par les mouvements non rapprochés.
  assert.equal(b.constats.find((c) => c.code === "B05")?.gravite, "majeure");
  assert.equal(new Set(b.constats.map((c) => c.id)).size, b.constats.length);
});

test("sans données, rien n'est déclaré conforme à tort", () => {
  const d = dossier({}), b = controler(d, d.exercices[0]);
  assert.equal(b.constats.length, 0);
  assert.deepEqual(b.controles.filter((c) => c.etat === "ok").map((c) => c.controle.code), []);
});

test("relevé de dépenses seul : croisé directement avec la banque", () => {
  const d = dossier({ ecritures: [ecr({}), ecr({ debit: 25000, tiers: "Martin", libelle: "Toiture" })], mouvements: [mvt({}), mvt({ montant: -7700, libelle: "VIR INCONNU" }), mvt({ date: "2025-12-20", montant: 500, libelle: "VIR RECU" })] });
  assert.equal(constats(d, "P09").length, 1);
  assert.match(constats(d, "P09")[0].titre, /Martin/);
  assert.deepEqual(constats(d, "B01").map((c) => c.enjeu), [7700]);
  assert.ok(!codes(d).includes("C01"));
});

test("doublons : une mensualité fixe n'en est pas un", () => {
  const mois = Array.from({ length: 12 }, (_, i) => ecr({ date: `2025-${String(i + 1).padStart(2, "0")}-05`, compte: "611", tiers: "Netclair", libelle: "Nettoyage", piece: `N${i}` }));
  assert.equal(constats(dossier({ ecritures: mois.map((e, i) => ({ ...e, libelle: `Nettoyage ${i + 1}/2025` })) }), "C07").length, 0);
  assert.equal(constats(dossier({ ecritures: mois.map((e, i) => ({ ...e, libelle: `Nettoyage ${i + 1}/2025` })) }), "P04").length, 0);
  assert.equal(constats(dossier({ ecritures: [...mois.map((e, i) => ({ ...e, libelle: `Nettoyage ${i + 1}/2025` })), ecr({ ...mois[4], id: "x", libelle: "Nettoyage 5/2025" })] }), "C07").length, 1);
});

test("rapprochement : règlement groupé, remise de chèques et choix manuel", () => {
  const groupe = dossier({ ecritures: [ecr({ date: "2025-03-01", debit: 10000 }), ecr({ date: "2025-03-20", debit: 15000 })], mouvements: [mvt({ date: "2025-04-02", montant: -25000 })] });
  assert.equal(constats(groupe, "P09").length, 0);
  const bq = (p: Partial<Ecriture>) => ecr({ compte: "512", debit: 0, credit: 0, tiers: "", libelle: "Règlement copropriétaire", ...p });
  const remise = dossier({ ecritures: [bq({ debit: 30000 }), bq({ debit: 12000 }), bq({ debit: 8000 }), ecr({ compte: "450", debit: 0, credit: 50000 })], mouvements: [mvt({ montant: 50000, libelle: "REMISE CHEQUES" })] });
  assert.ok(!codes(remise).includes("B01") && !codes(remise).includes("B02"));
  const a = bq({ credit: 4200, libelle: "Fournitures" }), m = mvt({ montant: -9900, libelle: "PRLV ZZ", date: "2025-03-11" });
  const manuel = dossier({ ecritures: [a, ecr({ compte: "401" })], mouvements: [m], liens: [{ banque: [m.id], ecritures: [a.id] }] });
  assert.ok(!codes(manuel).includes("B01"));
  assert.equal(constats(manuel, "B03")[0].enjeu, 5700);
});

test("seuils légaux", () => {
  const budget = [{ id: "p", compte: "611", libelle: "", montant: 6000000, precedent: null }];
  const f = (p: object) => { const d = dossier({ budget }); Object.assign(d.exercices[0].parametres, p); return constats(d, "F01"); };
  assert.equal(f({ cotisationTravaux: 300000 }).length, 0);
  assert.equal(f({ cotisationTravaux: 299900 })[0].enjeu, 100);
  assert.equal(f({ cotisationTravaux: 300000, planTravaux: 20000000 })[0].enjeu, 200000);
  const avance = (v: number) => constats(dossier({ budget, ecritures: [ecr({ compte: "1031", debit: 0, credit: v }), ecr({ compte: "450", debit: v })] }), "T05").length;
  assert.equal(avance(1000000), 0);
  assert.equal(avance(1000100), 1);
  const impayes = (solde: number, lots: number) => { const d = dossier({ budget, coproprietaires: [{ id: "c", nom: "X", lots: "1", tantiemes: 1, appels: null, solde }] }); d.copro.lotsPrincipaux = lots; return constats(d, "T04").find((c) => c.id.endsWith("seuil"))?.gravite; };
  assert.equal(impayes(1500000, 20), "critique");
  assert.equal(impayes(1499000, 20), "mineure");
  assert.equal(impayes(900000, 250), "critique");
});

test("une anomalie justifiée sort du total à justifier", () => {
  const d = dossierExemple(), ex = d.exercices[1], avant = controler(d, ex), k = avant.constats.find((c) => c.code === "C07")!;
  ex.suivis[k.id] = { statut: "justifiee", note: "" };
  const apres = controler(d, ex);
  assert.equal(avant.enjeu - apres.enjeu > 0, true);
  assert.equal(apres.constats.length, avant.constats.length);
});

test("sauvegarde : aller-retour et refus d'un fichier étranger", () => {
  const d = { version: 1, theme: "auto", dossiers: [dossierExemple()], dossierId: "", exerciceId: "" };
  assert.equal(valider(JSON.parse(JSON.stringify(d))).exerciceId, "exemple-2025");
  assert.throws(() => valider({ a: 1 }), /pas une sauvegarde/);
});

test("ressemblance des libellés tronqués", () => {
  assert.ok(ressemblance("Durand Plomberie FAC", "VIR SEPA DURAND PLOMB") >= 0.9);
  assert.equal(ressemblance("Facture 2025", "VIREMENT SEPA 2025"), 0);
});
