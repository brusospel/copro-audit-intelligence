import test from "node:test";
import assert from "node:assert/strict";
import { toutAnalyser } from "../src/analyses.ts";
import { comparerPlusieurs } from "../src/comparaison.ts";
import { appliquer, corriger, decrire, origineDe, proposer, remonter, retirer } from "../src/corrections.ts";
import { dossierDemo } from "../src/demo.ts";
import { COPRO, nouvelExercice, valider, type Correction, type Dossier, type Ecriture, type Exercice } from "../src/modele.ts";

let n = 0;
const ecr = (p: Partial<Ecriture>): Ecriture => ({ id: `e${n++}`, date: "2023-03-10", compte: "611", nomCompte: "", journal: "ACH", piece: `P${n}`, libelle: "Nettoyage", tiers: "Netclair", debit: 60000, credit: 0, ...p });
const nom = (e: Exercice) => e.fin.slice(0, 4);
const annee = (a: number, ecritures: Ecriture[]) => nouvelExercice(`${a}-01-01`, `${a}-12-31`, { id: `x${a}`, ecritures });
const mensuel = (a: number, debit = 60000) => Array.from({ length: 12 }, (_, i) => ecr({ date: `${a}-${String(i + 1).padStart(2, "0")}-05`, debit, piece: `NS${a}${i}` }));
const dossier = (...exercices: Exercice[]): Dossier => ({ id: "d", copro: COPRO, exercices });
const tous = (d: Dossier) => comparerPlusieurs(d, d.exercices.map((e) => e.id), nom);
const proposees = (d: Dossier) => proposer(d, toutAnalyser(appliquer(d)).bilans, nom, "2026-01-01");
const c = (exerciceId: string, ecritureId: string, p: Partial<Correction> = {}): Correction => ({ exerciceId, ecritureId, nature: "modifier", motif: "", le: "2026-01-01", ...p });
const charges = (e: Exercice) => e.ecritures.filter((x) => x.compte.startsWith("6")).reduce((s, x) => s + x.debit - x.credit, 0);

test("trois exercices : chacun est comparé au précédent, dans l'ordre", () => {
  const d = dossier(annee(2025, mensuel(2025, 90000)), annee(2023, mensuel(2023)), annee(2024, mensuel(2024))), m = tous(d);
  assert.deepEqual(m.exercices.map(nom), ["2023", "2024", "2025"]);
  assert.deepEqual(m.total.map((t) => t.montant), [720000, 720000, 1080000]);
  assert.ok(m.ecarts.length > 0 && m.ecarts.every((e) => nom(e.de) === "2024" && nom(e.vers) === "2025"));
  assert.deepEqual(m.postes[0].cases.map((k) => k.anormal), [false, false, true]);
  assert.deepEqual(comparerPlusieurs(d, ["x2023", "x2025"], nom).exercices.map(nom), ["2023", "2025"]);
});
test("une facture répétée à deux ans d'écart est vue, et une seule fois par exercice", () => {
  const f = (a: number) => ecr({ date: `${a}-12-01`, compte: "615", tiers: "Durand", piece: "FA-7781" }), doubles = (d: Dossier) => tous(d).ecarts.filter((e) => e.cle.includes("facture-")).map((e) => `${nom(e.de)}-${nom(e.vers)}`).sort();
  assert.deepEqual(doubles(dossier(annee(2022, [f(2022)]), annee(2023, mensuel(2023)), annee(2024, [f(2024)]))), ["2022-2024"]);
  assert.deepEqual(doubles(dossier(annee(2022, [f(2022)]), annee(2023, [f(2023)]), annee(2024, [f(2024)]))), ["2022-2023", "2023-2024"]);
});
test("un exercice sans comptes est écarté, pas compté à zéro", () => {
  const m = tous(dossier(annee(2022, []), annee(2023, mensuel(2023)), annee(2024, mensuel(2024))));
  assert.deepEqual([m.vides.map(nom), m.exercices.map(nom), m.ecarts.length], [["2022"], ["2023", "2024"], 0]);
});
test("une anomalie de deux exercices sur trois est répétée", () => {
  const sans = (a: number) => [ecr({ date: `${a}-02-01`, compte: "615", piece: "", debit: 100000 }), ...mensuel(a)], k = (d: Dossier) => tous(d).controles.find((x) => x.code === "C06");
  const r = k(dossier(annee(2022, sans(2022)), annee(2023, mensuel(2023)), annee(2024, sans(2024))));
  assert.deepEqual([r?.etat, r?.nombres], ["repetee", [1, 0, 1]]);
  assert.equal(k(dossier(annee(2022, mensuel(2022)), annee(2023, mensuel(2023)), annee(2024, sans(2024))))?.etat, "nouvelle");
  assert.equal(k(dossier(annee(2022, mensuel(2022)), annee(2023, sans(2023)), annee(2024, mensuel(2024))))?.etat, "disparue");
});

test("déplacer, changer de compte, changer de montant, annuler : le syndic garde ses écritures", () => {
  const l = [1, 2, 3, 4].map((i) => ecr({ id: `k${i}`, date: "2024-02-01", debit: i * 1000 })), d = dossier(annee(2023, mensuel(2023)), annee(2024, l)), avant = JSON.stringify(d.exercices);
  const r = corriger(d, [c("x2024", "k1", { vers: "x2023" }), c("x2024", "k2", { compte: "615" }), c("x2024", "k3", { montant: -500 }), c("x2024", "k4", { nature: "annuler" })]), a = appliquer(r);
  assert.equal(JSON.stringify(r.exercices), avant);
  assert.deepEqual(a.exercices.map(charges), [721000, 1500]);
  assert.deepEqual(a.exercices[1].ecritures.map((e) => [e.compte, e.debit, e.credit]), [["615", 2000, 0], ["611", 0, 500]]);
  assert.deepEqual(tous(r).total.map((t) => [t.syndic, t.montant]), [[720000, 721000], [10000, 1500]]);
  // La ligne déplacée remonte à son écriture d'origine, pour être corrigée à nouveau.
  const o = remonter(r, "x2023", a.exercices[0].ecritures.at(-1)!)!;
  assert.deepEqual([o.ex.id, o.e.id, decrire(r, o, nom)], ["x2024", "k1", "Déplacée vers : 2023"]);
});
test("une seule correction par écriture ; la retirer rend les comptes d'origine", () => {
  const d = dossier(annee(2023, [ecr({ id: "k" })]), annee(2024, mensuel(2024))), un = corriger(d, [c("x2023", "k", { montant: 1 })]), deux = corriger(un, [c("x2023", "k", { nature: "annuler" })]);
  assert.equal(deux.corrections!.length, 1);
  assert.equal(appliquer(retirer(deux, deux.corrections![0])).exercices, d.exercices);
});
test("toutes les charges d'un exercice annulées : il vaut zéro, sans décaler les autres", () => {
  const d = corriger(dossier(annee(2022, mensuel(2022)), annee(2023, [ecr({ id: "k" })]), annee(2024, mensuel(2024))), [c("x2023", "k", { nature: "annuler" })]);
  assert.deepEqual(tous(d).total.map((t) => [t.syndic, t.montant]), [[720000, 720000], [60000, 0], [720000, 720000]]);
});
test("une correction devenue sans objet est ignorée", () => {
  const d = corriger(dossier(annee(2023, [ecr({ id: "k" })]), annee(2024, mensuel(2024))), [c("x2023", "absente", { nature: "annuler" }), c("x2023", "k", { vers: "supprime" })]);
  assert.equal(appliquer(d), d);
  assert.deepEqual(d.corrections!.map((x) => origineDe(d, x)), [null, null]);
});
test("le fournisseur écrit sur la seule ligne 401 suit l'écriture déplacée", () => {
  const p = { piece: "F9", date: "2024-01-20", libelle: "Solde", tiers: "" }, d = dossier(annee(2023, mensuel(2023)), annee(2024, [ecr({ ...p, id: "k" }), ecr({ ...p, compte: "401", nomCompte: "Voltalis Energie", debit: 0, credit: 60000 })]));
  assert.equal(appliquer(corriger(d, [c("x2024", "k", { vers: "x2023" })])).exercices[0].ecritures.at(-1)!.tiers, "Voltalis Energie");
});
test("les corrections survivent à une sauvegarde", () => {
  const d = corriger(dossier(annee(2023, [ecr({ id: "k" })])), [c("x2023", "k", { montant: 5, motif: "Erreur" })]);
  assert.deepEqual(valider(JSON.parse(JSON.stringify({ dossiers: [d] }))).dossiers[0].corrections, d.corrections);
});

test("propositions : double entre exercices annulé une fois, dépense d'une autre année déplacée", () => {
  const f = (a: number) => ecr({ id: `f${a}`, date: `${a}-12-01`, compte: "615", tiers: "Durand", piece: "FA-7781" });
  const d = dossier(annee(2023, [...mensuel(2023), f(2023)]), annee(2024, [...mensuel(2024), f(2024), ecr({ id: "v", date: "2024-01-20", compte: "602", tiers: "Voltalis", libelle: "Solde électricité 2023" })])), p = proposees(d), l = p.flatMap((x) => x.corrections);
  assert.deepEqual(l.map((x) => [x.exerciceId, x.ecritureId, x.nature, x.vers]), [["x2024", "f2024", "annuler", undefined], ["x2024", "v", "modifier", "x2023"]]);
  const fait = corriger(d, l);
  assert.deepEqual(proposees(fait), []);
  assert.ok(!tous(fait).ecarts.some((e) => e.cle.includes("facture-")));
  // Écartée, une proposition ne revient pas et ne change rien aux montants.
  const ecarte = corriger(d, l.map((x) => c(x.exerciceId, x.ecritureId, { nature: "ignorer" })));
  assert.deepEqual(proposees(ecarte), []);
  assert.deepEqual(tous(ecarte).total, tous(d).total);
});
test("propositions : une provision contre-passée n'est pas un double", () => {
  const f = { compte: "615", tiers: "Durand", piece: "FA-7781" };
  assert.deepEqual(proposees(dossier(annee(2023, [ecr({ ...f, date: "2023-12-31" })]), annee(2024, [ecr({ ...f, date: "2024-01-01", piece: "EXT1", debit: 0, credit: 60000 }), ecr({ ...f, date: "2024-01-15" })]))), []);
});
test("la démonstration propose des corrections justes", async () => {
  const { dossier: d } = await dossierDemo("2026-01-15"), p = proposees(d);
  if (process.env.VOIR) console.log([...p.map((x) => `${x.titre} | ${x.detail}`), "", ...tous(d).ecarts.map((e) => `${nom(e.de)}-${nom(e.vers)} ${e.gravite} | ${e.titre}`)].join("\n"));
  assert.ok(p.some((x) => x.titre.startsWith("Annuler") && x.titre.includes("Durand Plomberie")));
  assert.ok(p.some((x) => x.titre.startsWith("Déplacer vers 2024") && x.titre.includes("Voltalis")));
});
