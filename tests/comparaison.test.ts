import test from "node:test";
import assert from "node:assert/strict";
import { comparer } from "../src/comparaison.ts";
import { comptesPropres, dossierExemple } from "../src/exemple.ts";
import { COPRO, nouvelExercice, type Dossier, type Ecriture, type Exercice } from "../src/modele.ts";

let n = 0;
const ecr = (p: Partial<Ecriture>): Ecriture => ({ id: `e${n++}`, date: "2023-03-10", compte: "611", nomCompte: "", journal: "ACH", piece: `P${n}`, libelle: "Nettoyage", tiers: "Netclair", debit: 60000, credit: 0, ...p });
const nom = (e: Exercice) => e.fin.slice(0, 4);
const annee = (a: number, ecritures: Ecriture[], p: Partial<Exercice> = {}) => nouvelExercice(`${a}-01-01`, `${a}-12-31`, { ecritures, ...p });
const mensuel = (a: number, combien: number, debit: number) => Array.from({ length: combien }, (_, i) => ecr({ date: `${a}-${String(Math.min(i + 1, 12)).padStart(2, "0")}-05`, debit, piece: `NS${a}${i}` }));
const comp = (x: Exercice, y: Exercice) => comparer({ id: "d", copro: COPRO, exercices: [x, y] }, x, y, nom);
const genres = (x: Exercice, y: Exercice) => comp(x, y).ecarts.map((e) => e.cle.split("-")[0]).sort();

test("deux années éloignées se comparent, dans n'importe quel ordre", () => {
  const x = annee(2021, mensuel(2021, 12, 60000)), y = annee(2025, mensuel(2025, 12, 90000)), c = comp(y, x);
  assert.equal(c.a, x); assert.equal(c.totalA, 720000); assert.equal(c.totalB, 1080000);
  assert.ok(Math.abs(c.variation! - 0.5) < 1e-9);
  assert.deepEqual(c.ecarts.map((e) => e.cle).sort(), ["poste-611", "prix-611-netclair"]);
});
test("deux années semblables ne donnent aucune anomalie", () => assert.deepEqual(genres(annee(2023, mensuel(2023, 12, 60000)), annee(2024, mensuel(2024, 12, 61000))), []));
test("une échéance de plus est signalée, pas un passage du trimestre au mois", () => {
  assert.deepEqual(genres(annee(2023, mensuel(2023, 12, 60000)), annee(2024, mensuel(2024, 13, 60000))), ["nombre"]);
  assert.deepEqual(genres(annee(2023, mensuel(2023, 4, 180000)), annee(2024, mensuel(2024, 12, 60000))), []);
});
test("postes et fournisseurs apparus ou disparus", () => {
  const base = (a: number, tiers = "Durand", libelle = "Travaux") => ecr({ date: `${a}-02-01`, compte: "615", tiers, libelle, debit: 100000 });
  assert.deepEqual(genres(annee(2023, [base(2023)]), annee(2024, [base(2024), ecr({ date: "2024-05-01", compte: "616", tiers: "Mutuelle des Toits" })])), ["poste"]);
  assert.deepEqual(genres(annee(2023, [base(2023)]), annee(2024, [base(2024, "Martin")])), ["nouveau", "parti"]);
  // Sans nom de fournisseur, aucune conclusion.
  assert.deepEqual(genres(annee(2023, [base(2023, "", "Fuite colonne")]), annee(2024, [base(2024, "", "Porte garage")])), []);
});
test("une facture présente dans deux exercices est critique", () => {
  const c = comp(annee(2022, [ecr({ date: "2022-12-01", piece: "FA-7781" })]), annee(2024, [ecr({ date: "2024-01-10", piece: "FA-7781" })]));
  assert.deepEqual(c.ecarts.map((e) => e.gravite), ["critique"]);
});
test("un premier exercice de dix-huit mois est ramené à la même durée", () => {
  const long = nouvelExercice("2022-07-01", "2023-12-31", { ecritures: [...mensuel(2022, 12, 60000).slice(6), ...mensuel(2023, 12, 60000)] });
  const c = comp(long, annee(2024, mensuel(2024, 12, 60000)));
  assert.deepEqual(c.ecarts, []); assert.equal(c.avertissements.length, 1); assert.ok(Math.abs(c.variation!) < 0.01);
});
test("des comptes incomplets sont annoncés", () => assert.match(comp(annee(2023, mensuel(2023, 12, 60000)), annee(2024, mensuel(2024, 6, 60000))).avertissements[0], /05\/06\/2024/));
test("impayés en hausse", () => {
  const p = (solde: number) => ({ coproprietaires: [{ id: "c", nom: "Adam", lots: "1", tantiemes: 0, appels: null, solde }] });
  assert.deepEqual(genres(annee(2023, mensuel(2023, 12, 60000), p(10000)), annee(2024, mensuel(2024, 12, 60000), p(200000))), ["impayes"]);
});
test("une anomalie présente les deux années est dite répétée, même classée la première", () => {
  const sansPiece = (a: number) => [ecr({ date: `${a}-02-01`, compte: "615", piece: "", debit: 100000 })];
  const x = annee(2023, sansPiece(2023)), y = annee(2024, sansPiece(2024)), r = comp(x, y).controles.filter((k) => k.etat === "repetee");
  assert.ok(r.length > 0);
  x.suivis = Object.fromEntries(x.ecritures.flatMap((e) => r.map((k) => [`${k.code}:${e.id}`, { statut: "corrigee" as const, note: "" }])));
  assert.deepEqual(comp(x, y).controles.filter((k) => k.etat === "repetee"), r);
});
test("l'exemple montre ses anomalies, les comptes propres aucune importante", () => {
  const f = (o: Dossier) => comparer(o, o.exercices[0], o.exercices[1], nom).ecarts;
  if (process.env.VOIR) for (const o of [dossierExemple(), comptesPropres()]) console.log(f(o).map((e) => `${e.gravite} | ${e.titre} | ${e.detail}`).join("\n"), "\n");
  assert.ok(f(dossierExemple()).some((e) => e.cle.startsWith("nombre-611")));
  assert.ok(f(comptesPropres()).every((e) => e.gravite === "mineure" || e.gravite === "info"));
});
