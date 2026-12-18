import test from "node:test";
import assert from "node:assert/strict";
import { controler } from "../src/controles.ts";
import { corriger } from "../src/corrections.ts";
import { comptesPropres } from "../src/exemple.ts";
import { ranger } from "../src/importer.ts";
import { convertir, devinerRoles } from "../src/lecture.ts";
import { direLu, rectifiees, rectifier, retablir } from "../src/lectures.ts";
import { COPRO, nouvelExercice, type Dossier } from "../src/modele.ts";

const ids = (d: Dossier) => controler(d, d.exercices[1]).constats.map((k) => k.id).sort();

test("un montant mal lu, dans les comptes ou en banque : rectifié, ses fausses anomalies disparaissent", () => {
  const juste = comptesPropres(), ex = juste.exercices[1], e = ex.ecritures.find((x) => x.compte === "611")!, m = ex.mouvements.find((x) => x.montant < 0)!;
  // Le scan est simulé : mêmes comptes, une ligne mal lue.
  const faux = (p: Partial<typeof ex>): Dossier => ({ ...juste, exercices: [juste.exercices[0], { ...ex, ...p }] });
  const a = faux({ ecritures: ex.ecritures.map((x) => (x === e ? { ...x, debit: e.debit + 60000 } : x)) }), b = faux({ mouvements: ex.mouvements.map((x) => (x === m ? { ...x, montant: m.montant - 60000 } : x)) });
  assert.notDeepEqual(ids(a), ids(juste)); assert.notDeepEqual(ids(b), ids(juste));
  assert.deepEqual(ids(rectifier(a, ex.id, e.id, { debit: e.debit })), ids(juste));
  assert.deepEqual(ids(rectifier(b, ex.id, m.id, { montant: m.montant })), ids(juste));
});

const ex = nouvelExercice("2025-01-01", "2025-12-31", { id: "ex" }), t = [["Date", "Compte", "Pièce", "Libellé", "Débit", "Crédit"], ["05/02/2025", "611", "A3", "Ménage", "750,00", ""], ["06/02/2025", "611", "A4", "Ménage", "100,00", ""]];
const r = convertir(t, devinerRoles(t, "ecritures"), "ecritures", ex), base = { nature: "ecritures" as const, r, compteId: "courant", source: "s", ouvert: ex, ou: { id: "ex" } };
const lu = ranger({ id: "d", copro: COPRO, exercices: [ex] }, { ...base, remplacer: false }).dossier, id = lu.exercices[0].ecritures[0].id;

test("la valeur lue est gardée, même après deux rectifications, et se rétablit", () => {
  const x = rectifier(rectifier(lu, "ex", id, { debit: 15000 }), "ex", id, { debit: 15100, piece: "A8" }), e = x.exercices[0].ecritures[0];
  assert.deepEqual([e.id, e.debit, e.lu], [id, 15100, { piece: "A3", debit: 75000 }]);
  assert.match(direLu(e), /débit 750,00.€, pièce A3/);
  assert.equal(rectifiees(x).length, 1);
  assert.deepEqual(retablir(x, "ex", id), { ...lu, corrections: undefined });
  // Remettre à la main la valeur lue efface la trace.
  assert.equal(rectifiees(rectifier(x, "ex", id, { debit: 75000, piece: "A3" })).length, 0);
});
test("réimporter le fichier ne ramène pas l'erreur, ni en ajoutant ni en remplaçant", () => {
  const x = rectifier(lu, "ex", id, { debit: 15000 });
  for (const remplacer of [false, true]) assert.deepEqual(ranger(x, { ...base, remplacer }).dossier.exercices[0].ecritures.map((e) => e.debit), [15000, 10000]);
});
test("rectifier retire la correction posée sur la mauvaise lecture", () => {
  const x = corriger(lu, [{ exerciceId: "ex", ecritureId: id, nature: "modifier", montant: 15000, motif: "", le: "2026-01-01" }]);
  assert.deepEqual(rectifier(x, "ex", id, { debit: 15000 }).corrections, []);
});
