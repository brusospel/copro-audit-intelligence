// Ce qui est propre à Copro Audit : pièces, fournisseurs, doublons dissimulés, pluriannuel, anciens classeurs, exports et rapport.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { ecrireXlsx } from "../src/classeur.ts";
import { certitude, confiance } from "../src/confiance.ts";
import { CONTROLES, controler } from "../src/controles.ts";
import { dossierDemo } from "../src/demo.ts";
import { comptesPropres } from "../src/exemple.ts";
import { classeurAudit } from "../src/export.ts";
import { fiches } from "../src/fournisseurs.ts";
import { CRITERES, evolution, indice } from "../src/indice.ts";
import { convertir, devinerNature, devinerRoles } from "../src/lecture.ts";
import { COPRO, nouvelExercice, type Dossier, type Ecriture, type Exercice, type LigneBalance, type Mouvement, type Piece } from "../src/modele.ts";
import { classer, ibanValide, lireChamps, luhn } from "../src/pieces.ts";
import { pluriannuel } from "../src/pluriannuel.ts";
import { rapportHtml } from "../src/rapport.ts";
import { lireXls } from "../src/xls.ts";

let n = 0;
const ecr = (p: Partial<Ecriture>): Ecriture => ({ id: `e${n++}`, date: "2025-03-10", compte: "615", nomCompte: "", journal: "ACH", piece: `P${n}`, libelle: "Réparation porte du hall", tiers: "Durand", debit: 10000, credit: 0, ...p });
const mvt = (p: Partial<Mouvement>): Mouvement => ({ id: `b${n++}`, compteId: "courant", date: "2025-03-15", libelle: "VIR DURAND", montant: -10000, solde: null, ...p });
const doc = (champs: Piece["champs"], p: Partial<Piece> = {}): Piece => ({ id: `d${n++}`.padEnd(64, "0"), nom: "f.pdf", type: "facture", taille: 1, ajouteLe: "2026-01-01", exerciceId: "ex", texte: "", champs, factures: [], ...p });
const dossier = (p: Partial<Exercice>, pieces: Piece[] = []): Dossier => ({ id: "d", copro: COPRO, exercices: [nouvelExercice("2025-01-01", "2025-12-31", { id: "ex", ...p })], pieces });
const constats = (d: Dossier, code: string) => controler(d, d.exercices.at(-1)!).constats.filter((c) => c.code === code);
const demo = await dossierDemo("2026-03-01"), ex = demo.dossier.exercices.at(-1)!, bilan = controler(demo.dossier, ex);
const fichier = (nom: string) => new Uint8Array(readFileSync(new URL(`fichiers/${nom}`, import.meta.url)));

test("ancien .xls : textes coupés entre blocs, dates, montants, formule", () => {
  const [f, ...reste] = lireXls(fichier("grand-livre.xls"));
  assert.equal(reste.length, 0);
  assert.equal(f.lignes.length, 902);
  assert.deepEqual(f.lignes[0], ["Date", "Compte", "Pièce", "Libellé", "Fournisseur", "Débit", "Crédit"]);
  f.lignes.slice(1, 901).forEach((l, i) => { const r = i + 1; assert.equal(l[0], `2025-${String(1 + (r % 12)).padStart(2, "0")}-${String(1 + (r % 28)).padStart(2, "0")}`); assert.equal(l[3], r % 2 ? `Nettoyage été n° ${r} €` : `Entretien du hall ${"x".repeat(r % 60)}`.trim()); assert.equal(l[5], `${100 + r},25`); });
  assert.deepEqual(lireXls(fichier("petit.xls"))[0].lignes, [["a", "1,50"]]);
  const r = convertir(f.lignes, devinerRoles(f.lignes, "ecritures"), "ecritures", { debut: "2025-01-01", fin: "2025-12-31" });
  assert.equal(r.lignes.length, 900);
});

test("identifiants : clés de contrôle", () => {
  assert.ok(ibanValide("FR1420041010050500013M02606")); assert.ok(!ibanValide("FR1420041010050500013M02607")); assert.ok(!ibanValide("FR14"));
  assert.ok(luhn("73282932000074")); assert.ok(!luhn("73282932000075"));
});

test("classement automatique des documents", () => {
  const t = (texte: string, nom = "scan.pdf") => classer(texte, nom).type;
  assert.equal(t("PROCÈS-VERBAL de l'assemblée générale\nRésolution n° 1, votent pour : 12, abstention : 0"), "pv");
  assert.equal(t("DURAND PLOMBERIE SIRET 732 829 320 00074\nFacture n° F-12\nTotal HT 100,00\nTVA 20,00\nNet à payer 120,00"), "facture");
  assert.equal(t("Contrat d'entretien\nLe prestataire... tacite reconduction, préavis"), "contrat");
  assert.equal(t("Balance générale au 31/12/2025\nSolde débiteur Solde créditeur"), "balance");
  assert.equal(t("GRAND LIVRE\nJournal pièce libellé débit crédit"), "grand-livre");
  assert.equal(t("Relevé de compte\nancien solde au 01/01 BIC VIR SEPA"), "releve");
  assert.equal(t("Appel de fonds du 1er trimestre\nà régler avant le 15/01, votre lot, quote-part"), "appel");
  assert.equal(t("Journal des achats\nfournisseur pièce"), "journal-achats");
  assert.equal(t("Bonjour, voici quelques nouvelles"), "autre");
});

test("lecture d'une facture", () => {
  const c = lireChamps("SARL DURAND PLOMBERIE\n12 rue des Lilas 69000 Lyon\nSIRET : 732 829 320 00074\nFacture n° FA-2025/118\nDate : 26/05/2025   Échéance : 25/06/2025\nTotal HT 540,00 €\nTVA 20 % 108,00 €\nNet à payer 1 648,00 €\nIBAN FR14 2004 1010 0505 0001 3M02 606 BIC PSSTFRPP", ["Durand Plomberie", "Orvalis"], ["Cabinet Orvalis"]);
  assert.deepEqual(c, { siret: "73282932000074", iban: "FR1420041010050500013M02606", numero: "FA-2025/118", date: "2025-05-26", ttc: 164800, fournisseur: "Durand Plomberie" });
  assert.equal(lireChamps("Facture du 12 mars 2025\nTotal TTC\n89,90").ttc, 8990);
});

test("démonstration : les anomalies des documents sont trouvées", () => {
  assert.ok(demo.fichiers.length > 40);
  assert.equal(new Set(demo.fichiers.map((f) => f.id)).size, demo.fichiers.length);
  assert.ok(demo.dossier.pieces!.every((p) => p.type === "contrat" || (p.champs.numero && p.champs.ttc && p.champs.date && p.champs.fournisseur && p.champs.iban)));
  const titres = (code: string) => bilan.constats.filter((k) => k.code === code).map((k) => k.titre).join("\n");
  assert.match(titres("V01"), /Voltalis/); assert.equal(titres("V01").split("\n").length, 1);
  assert.match(titres("V02"), /Orvalis|Etancheo/); assert.match(titres("V03"), /Droguerie.*90,00/); assert.match(titres("V05"), /^1 facture sans SIRET/);
  assert.match(titres("V06"), /Chaudier/); assert.doesNotMatch(titres("V06"), /Verval|Netclair/); assert.match(titres("V07"), /Orvalis/); assert.match(titres("V04"), /absentes/);
  assert.ok(bilan.constats.find((k) => k.code === "C07")!.pieces.length > 0, "l'anomalie mène à sa facture");
});

test("comptes propres : les nouveaux contrôles restent muets", () => {
  const d = comptesPropres(), codes = controler(d, d.exercices[1]).constats.map((k) => k.code);
  for (const c of ["C18", "C19", "C20", "C21", "B13"]) assert.ok(!codes.includes(c), c);
});

test("doublons dissimulés : montant retouché et facture découpée", () => {
  const a = ecr({ debit: 124500, libelle: "Remplacement du digicode" });
  assert.equal(constats(dossier({ ecritures: [a, ecr({ debit: 125900, date: "2025-04-02", libelle: "Remplacement du digicode" })] }), "C19").length, 1);
  assert.equal(constats(dossier({ ecritures: [a, ecr({ debit: 142500, date: "2025-04-02", libelle: "Remplacement du digicode" })] }), "C19").length, 1);
  assert.equal(constats(dossier({ ecritures: [a, ecr({ debit: 125900, date: "2025-04-02", libelle: "Réparation du portail" })] }), "C19").length, 0);
  const part = (debit: number, jour: string, libelle: string) => ecr({ debit, date: `2025-04-${jour}`, libelle });
  assert.equal(constats(dossier({ ecritures: [a, part(50000, "02", "Platine"), part(74500, "09", "Câblage")] }), "C18").length, 1);
  assert.equal(constats(dossier({ ecritures: [a, part(50000, "02", "Platine"), part(74400, "09", "Câblage")] }), "C18").length, 0);
});

test("bénéficiaire du virement différent du fournisseur", () => {
  const essai = (libelle: string) => constats(dossier({ ecritures: [ecr({ debit: 45000 })], mouvements: [mvt({ montant: -45000, libelle })] }), "B13").length;
  assert.equal(essai("VIR SEPA MARTIN CONSEIL"), 1); assert.equal(essai("VIR SEPA DURAND"), 0); assert.equal(essai("CHEQUE 1234567"), 0);
});

test("balance comparée au grand livre", () => {
  const t = [["Compte", "Intitulé", "Débit", "Crédit", "Solde débiteur", "Solde créditeur"], ["401000", "Fournisseurs", "100,00", "150,00", "", "50,00"], ["611000", "Nettoyage", "100,00", "", "100,00", ""], ["615000", "Réparations", "30,00", "", "30,00", ""]];
  assert.equal(devinerNature(t, "Balance générale.xlsx"), "balance");
  const r = convertir(t, devinerRoles(t, "balance"), "balance", { debut: "2025-01-01", fin: "2025-12-31" }).lignes as LigneBalance[];
  assert.deepEqual(r.map((l) => [l.compte, l.solde]), [["401000", -5000], ["611000", 10000], ["615000", 3000]]);
  const k = constats(dossier({ balance: r, ecritures: [ecr({ compte: "611000" }), ecr({ compte: "615000", debit: 9000 }), ecr({ compte: "401000", debit: 0, credit: 5000 })] }), "C20");
  assert.deepEqual(k.map((x) => x.enjeu), [6000]);
});

test("pièces : montant différent, deux versions, choix de l'utilisateur", () => {
  const f = ecr({ piece: "F-77", debit: 12000 }), champs = { fournisseur: "Durand", numero: "F77", ttc: 10000, date: "2025-03-09" };
  assert.equal(constats(dossier({ ecritures: [f] }, [doc(champs)]), "V03")[0].enjeu, 2000);
  assert.equal(constats(dossier({ ecritures: [f] }, [doc(champs), doc({ ...champs, ttc: 12000 })]), "V08").length, 1);
  assert.equal(constats(dossier({ ecritures: [f] }, [doc({ fournisseur: "Autre", ttc: 5 }, { factures: [f.id] })]), "V04").length, 0);
});

test("facture qui revient trois ans après", () => {
  const d = dossier({ ecritures: [ecr({ piece: "ZX-4410", debit: 33300 })] });
  d.exercices.unshift(nouvelExercice("2022-01-01", "2022-12-31", { id: "vieux", ecritures: [ecr({ piece: "ZX-4410", debit: 33300, date: "2022-03-10" })] }));
  assert.equal(constats(d, "C17").length, 1);
});

test("fiches fournisseurs et pluriannuel", () => {
  const bilans = demo.dossier.exercices.map((e) => controler(demo.dossier, e)), l = fiches(demo.dossier, bilans), p = pluriannuel(bilans, l, 10);
  const net = l.find((f) => f.nom === "Netclair Services")!, volt = l.find((f) => f.nom === "Voltalis Energie")!;
  assert.equal(net.annees.length, 3); assert.equal(net.contrats.length, 1); assert.equal(volt.ibans.length, 2); assert.equal(volt.sirets.length, 1); assert.equal(l.find((f) => f.nom === "Cabinet Orvalis")!.syndic, true);
  assert.deepEqual(p.exercices.map((e) => e.debut.slice(0, 4)), ["2022", "2023", "2024", "2025"]);
  assert.equal(pluriannuel(bilans, l, 3).exercices.length, 3);
  assert.ok(p.arrives.some((a) => a.f === net && a.ex.debut.startsWith("2023"))); assert.ok(p.partis.some((a) => a.f.nom === "Propreté du Parc"));
  assert.ok(p.postes.find((x) => x.compte === "602")!.cases.at(-1)!.anormal);
  assert.equal(p.total.at(-1)!.montant, bilan.postes.reduce((s, x) => s + x.realise, 0));
});

test("indice : sept critères, cent points", () => {
  assert.equal(CRITERES.reduce((s, c) => s + c[2], 0), 100);
  const i = indice(bilan, "2026-03-01");
  assert.ok(i.domaines.every((d) => d.points === null || (d.points >= 0 && d.points <= d.part)));
});

test("confiance : toujours entre 1 et 99, un libellé vague n'est jamais un fait établi", () => {
  for (const k of bilan.constats) assert.ok(confiance(k) >= 1 && confiance(k) <= 99, k.code);
  const k = bilan.constats.find((x) => x.code === "C21")!;
  assert.equal(certitude(k), "verifier");
  assert.equal(new Set(CONTROLES.map((c) => c.code)).size, CONTROLES.length);
});

test("classeur Excel : texte jamais pris pour une formule, montants en euros", () => {
  const z = unzipSync(ecrireXlsx([{ nom: "A/B", colonnes: [["T", "texte", 10], ["M", "euros", 10], ["D", "date", 10]], lignes: [["=1+1 <b>", 12345, "2025-01-01"], [null, null, null]] }, { nom: "A/B", colonnes: [["T", "texte", 10]], lignes: [] }]));
  const f = strFromU8(z["xl/worksheets/sheet1.xml"]);
  assert.match(f, /inlineStr"><is><t xml:space="preserve">=1\+1 &lt;b&gt;/); assert.doesNotMatch(f, /<f>/); assert.match(f, /<v>123.45<\/v>/); assert.match(f, /<v>45658<\/v>/);
  assert.match(strFromU8(z["xl/workbook.xml"]), /name="A B"[^]*name="A B 2"/);
});

test("rapport et classeur complets de la démonstration", () => {
  const d = demo.dossier, bilans = d.exercices.map((e) => controler(d, e)), l = fiches(d, bilans), p = pluriannuel(bilans, l, 10), i = indice(bilan, "2026-03-01"), nom = (e: Exercice) => e.debut.slice(0, 4);
  const t = rapportHtml({ d, b: bilan, i, dateDroit: "2025-12-01", bilans, annees: evolution(d, "2026-03-01"), fiches: l, p, nomExercice: nom });
  for (let k = 1; k <= 13; k++) assert.match(t, new RegExp(`<h2>${k}\\. `));
  assert.doesNotMatch(t, /undefined|\bNaN\b|Coprolynx|fraude/);
  assert.ok(Object.keys(unzipSync(classeurAudit(d, bilan, i, l, p, nom))).length >= 13);
  // Avec une correction, le rapport et le classeur la listent ; les chiffres du syndic ne bougent pas.
  const e = d.exercices.at(-1)!.ecritures.find((x) => x.compte.startsWith("6"))!, c = { ...d, corrections: [{ exerciceId: d.exercices.at(-1)!.id, ecritureId: e.id, nature: "annuler" as const, motif: "Essai <b>", le: "2026-03-01" }] };
  const r = rapportHtml({ d: c, b: bilan, i, dateDroit: "2025-12-01", bilans, annees: evolution(d, "2026-03-01"), fiches: l, p, nomExercice: nom });
  assert.doesNotMatch(t, /Corrections proposées/); assert.match(r, /Corrections proposées/); assert.match(r, /Essai &lt;b&gt;/); assert.doesNotMatch(r, /undefined|\bNaN\b/);
  assert.match(strFromU8(unzipSync(classeurAudit(c, bilan, i, l, p, nom))["xl/workbook.xml"]), /name="Corrections"/);
});

test("balance et grand livre : des numéros de longueurs différentes désignent le même compte", () => {
  const l = (solde: number) => [{ id: "b1", compte: "615000", nom: "Entretien", debit: solde, credit: 0, solde }] as unknown as LigneBalance[], ecritures = [ecr({}), ecr({ compte: "401", debit: 0, credit: 10000 })];
  assert.equal(constats(dossier({ balance: l(10000), ecritures }), "C20").length, 0);
  assert.equal(constats(dossier({ balance: l(25000), ecritures }), "C20")[0].enjeu, 15000);
});
