// Rangement des lignes importées dans les bons exercices.
import test from "node:test";
import assert from "node:assert/strict";
import { ajouterPieces, datesPour, horsExercice, ranger } from "../src/importer.ts";
import { convertir, devinerRoles } from "../src/lecture.ts";
import { COPRO, nouvelExercice, type Dossier, type Piece } from "../src/modele.ts";

const ex = nouvelExercice("2025-01-01", "2025-12-31", { id: "ex" }), d: Dossier = { id: "d", copro: COPRO, exercices: [ex] };
const t = [["Date", "Compte", "Pièce", "Libellé", "Débit", "Crédit"], ["05/02/2023", "611", "A1", "Ménage", "100,00", ""], ["05/02/2024", "611", "A2", "Ménage", "100,00", ""], ["05/02/2025", "611", "A3", "Ménage", "100,00", ""], ["06/02/2025", "611", "A4", "Ménage", "100,00", ""]];
const r = convertir(t, devinerRoles(t, "ecritures"), "ecritures", ex), base = { nature: "ecritures" as const, r, compteId: "courant", remplacer: false, source: "s", ouvert: ex };

test("calendrier des exercices à créer", () => {
  assert.deepEqual(datesPour("2023-05-01", ex), { debut: "2023-01-01", fin: "2023-12-31" });
  const decale = { debut: "2024-07-01", fin: "2025-06-30" };
  assert.deepEqual(datesPour("2023-03-01", decale), { debut: "2022-07-01", fin: "2023-06-30" });
  assert.deepEqual(datesPour("2023-07-01", decale), { debut: "2023-07-01", fin: "2024-06-30" });
});
test("un fichier de trois années crée les exercices manquants, sans doublon au second import", () => {
  assert.equal(horsExercice(r, ex), 0.5);
  const x = ranger(d, { ...base, ou: "dates" });
  assert.equal(x.crees.length, 2); assert.equal(x.ajoutees, 4);
  assert.deepEqual(x.dossier.exercices.map((e) => [e.debut.slice(0, 4), e.ecritures.length]).sort(), [["2023", 1], ["2024", 1], ["2025", 2]]);
  assert.ok(x.dossier.exercices.every((e) => e.ecritures.every((l) => l.source === "s")));
  const y = ranger(x.dossier, { ...base, ou: "dates", source: "autre" });
  assert.equal(y.ajoutees, 0); assert.equal(y.crees.length, 0);
});
test("exercice choisi, créé ou remplacé", () => {
  assert.equal(ranger(d, { ...base, ou: { id: "ex" } }).dossier.exercices[0].ecritures.length, 4);
  const x = ranger(d, { ...base, ou: { debut: "2023-01-01", fin: "2023-12-31" } });
  assert.equal(x.dossier.exercices.find((e) => e.id === x.crees[0].id)!.ecritures.length, 4); assert.equal(d.exercices[0].ecritures.length, 0);
  const plein = ranger(d, { ...base, ou: { id: "ex" } }).dossier;
  assert.equal(ranger(plein, { ...base, remplacer: true, ou: { id: "ex" } }).dossier.exercices[0].ecritures.length, 4);
});
test("un même document n'est rangé qu'une fois", () => {
  const p = { id: "a" } as Piece;
  assert.equal(ajouterPieces(ajouterPieces(d, [p, p]), [p]).pieces!.length, 1);
});
