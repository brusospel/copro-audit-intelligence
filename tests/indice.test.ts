import test from "node:test";
import assert from "node:assert/strict";
import { controler, type Bilan } from "../src/controles.ts";
import { dossierExemple } from "../src/exemple.ts";
import { changerStatut, enRetard, evolution, indice } from "../src/indice.ts";
import { COPRO, nouvelExercice, type Dossier, type Ecriture, type Suivi } from "../src/modele.ts";
import { relanceHtml } from "../src/rapport.ts";

const JOUR = "2026-03-01";
const exemple = () => { const d = dossierExemple(), ex = d.exercices[1]; return { d, ex, b: controler(d, ex) }; };
const note = (d: Dossier, i = 1) => indice(controler(d, d.exercices[i]), JOUR);
const ouverts = (b: Bilan) => b.constats.filter((k) => k.gravite !== "info");
const ecr = (id: string, p: Partial<Ecriture>): Ecriture => ({ id, date: "2025-03-10", compte: "512", nomCompte: "", journal: "BQ", piece: id, libelle: "Opération", tiers: "", debit: 0, credit: 0, ...p });

test("sans assez de contrôles, aucune note", () => {
  const vide: Dossier = { id: "d", copro: COPRO, exercices: [nouvelExercice("2025-01-01", "2025-12-31")] };
  assert.equal(note(vide, 0).note, null);
  assert.equal(note(exemple().d, 0).note, null); // dépenses seules : 100/100 serait trompeur
});

test("exemple : note basse, qui remonte quand le syndic justifie tout", () => {
  const { d, ex, b } = exemple(), i = note(d);
  assert.ok(i.note! >= 45 && i.note! < 65, `${i.note}`);
  assert.equal(i.freins[0].constat.gravite, "critique");
  for (const k of ouverts(b)) ex.suivis[k.id] = { statut: "justifiee", note: "" };
  assert.equal(note(d).note, i.potentiel);
  assert.equal(note(d).note, 100);
});

test("régler une anomalie rend les points annoncés", () => {
  const { d, ex } = exemple(), i = note(d), f = i.freins[0];
  ex.suivis[f.constat.id] = { statut: "corrigee", note: "" };
  assert.ok(Math.abs(note(d).note! - i.note! - f.points) <= 1);
});

test("une anomalie confirmée abaisse le potentiel", () => {
  const { d, ex } = exemple(), i = note(d);
  ex.suivis[i.freins[0].constat.id] = { statut: "confirmee", note: "" };
  assert.equal(note(d).note, i.note);
  assert.ok(note(d).potentiel! < 100);
});

test("un même fait ne compte qu'une fois", () => {
  const codes = note(exemple().d).freins.map((f) => f.constat.code);
  assert.ok(codes.includes("C02") && !codes.includes("C01"));
  assert.ok(codes.includes("B02") && !codes.includes("B05"));
});

test("une question sans objet ne joue pas", () => {
  const { d, ex } = exemple(), total = note(d).domaines.find((x) => x.critere === "transparence")!.total;
  ex.reponses["extranet"] = "sans-objet";
  assert.equal(note(d).domaines.find((x) => x.critere === "transparence")!.total, total - 1);
});

test("suivi : dates de demande et de réponse", () => {
  const a = changerStatut(undefined, "demandee", "2026-01-10");
  assert.deepEqual(a, { statut: "demandee", note: "", demandeLe: "2026-01-10" });
  assert.equal(enRetard(a, "2026-02-09"), false);
  assert.equal(enRetard(a, "2026-02-10"), true);
  const b = changerStatut(a, "justifiee", "2026-01-20");
  assert.equal(b.reponduLe, "2026-01-20");
  assert.equal(changerStatut(a, "confirmee", "2026-03-01").reponduLe, undefined);
  assert.equal(changerStatut(b, "ouverte", "2026-03-01").demandeLe, undefined);
});

test("réponses du syndic : délai, retard et effet sur la note", () => {
  const { d, ex, b } = exemple(), avant = note(d), l = ouverts(b);
  const s = (p: Partial<Suivi>): Suivi => ({ statut: "demandee", note: "", demandeLe: "2026-01-01", ...p });
  ex.suivis[l[0].id] = s({ demandeLe: "2026-02-20" });
  assert.equal(note(d).reponses.note, null);
  assert.equal(note(d).note, avant.note);
  for (const k of l.slice(1, 6)) ex.suivis[k.id] = s({});
  assert.equal(note(d).reponses.enRetard, 5);
  assert.equal(note(d).reponses.note, 0);
  assert.ok(note(d).note! < avant.note!);
  ex.suivis[l[1].id] = s({ reponduLe: "2026-01-11" }); ex.suivis[l[2].id] = s({ reponduLe: "2026-02-20" });
  assert.equal(note(d).reponses.delai, 30);
  assert.equal(note(d).reponses.note, 30);
  const lettre = relanceHtml(d, ex, l.slice(3, 4), JOUR);
  assert.match(lettre, /01\/01\/2026/); assert.match(lettre, />59</);
});

test("reprise des soldes et enchaînement des relevés", () => {
  const an = (id: string, banque: number, dette = banque): Ecriture[] => [ecr(`${id}a`, { journal: "AN", debit: banque }), ecr(`${id}b`, { journal: "AN", compte: "401", credit: dette, tiers: "Durand" })];
  const faire = (repris: number, ouverture: number) => {
    const a = nouvelExercice("2024-01-01", "2024-12-31", { ecritures: an("x", 100000) }), b = nouvelExercice("2025-01-01", "2025-12-31", { ecritures: an("y", repris, 100000) });
    a.comptesBancaires[0].cloture = 100000; b.comptesBancaires[0].ouverture = ouverture;
    const d: Dossier = { id: "d", copro: COPRO, exercices: [a, b] };
    return controler(d, b).constats.filter((k) => k.code === "C12" || k.code === "B11").map((k) => [k.code, k.enjeu]);
  };
  assert.deepEqual(faire(100000, 100000), []);
  assert.deepEqual(faire(90000, 95000), [["C12", 10000], ["B11", 5000]]);
});

test("évolution : seuls les exercices notés apparaissent", () => {
  assert.deepEqual(evolution(exemple().d, JOUR).map((x) => x.ex.id), ["exemple-2025"]);
});
