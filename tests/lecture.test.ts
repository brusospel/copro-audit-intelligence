import test from "node:test";
import assert from "node:assert/strict";
import { convertir, devinerNature, devinerRoles, lireCsv, lireDate, lireMontant, lireOfx, lireQif, type Nature } from "../src/lecture.ts";
import { lirePeriode, reperer, rolesAnnexe } from "../src/sections.ts";
import { fusionner, type Ecriture, type Mouvement } from "../src/modele.ts";
import { enBouts, enTableau, retablirVirgules, sensDuTexte, voter, type Bout, type LigneOcr } from "../src/tableau.ts";

const periode = { debut: "2025-01-01", fin: "2025-12-31" };
const lire = (csv: string, nature: Nature) => { const t = lireCsv(csv); return convertir(t, devinerRoles(t, nature), nature, periode); };

test("montants", () => {
  const cas: [string, number | null][] = [["1 234,56", 123456], ["1.234,56", 123456], ["1,234.56", 123456], ["1 234,56 €", 123456], ["-12,5", -1250], ["12,50-", -1250], ["(12.50)", -1250], ["12,50 D", -1250], ["12,50 CR", 1250],
    ["1.234", 123400], ["−8,00", -800], ["1'250.00", 125000], ["", null], ["abc", null], ["12/03", null], ["0,00", 0]];
  for (const [s, v] of cas) assert.equal(lireMontant(s), v, s);
});

test("montants collés : jamais de somme astronomique", () => {
  for (const s of ["150,00 1 234,56", "2333.65 282860. 2640.00", "2639. 6506. 17198.", "12 11.25", "1.234,56 78", "123456789012"]) assert.equal(lireMontant(s), null, s);
  for (const [s, v] of [["-1925. 19", -192519], ["1 234 567,89", 123456789], ["1.234.567", 123456700], ["EUR 12,00", 1200]] as const) assert.equal(lireMontant(s), v, s);
});

test("page imprimée de côté : sens de la majorité du texte", () => {
  const t = (a: number, signes: number) => ({ transform: [Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180), 0, 0, 0, 0], signes });
  assert.equal(sensDuTexte([t(89, 500), t(91, 300), t(0, 20)], 0), 90);
  assert.equal(sensDuTexte([t(-1, 500), t(90, 10)], 90), 0);
  assert.equal(sensDuTexte([t(-90, 5)], 0), 270);
  assert.equal(sensDuTexte([], 90), 90);
});

test("reste de marge devant la date, compte à huit chiffres dans le budget", () => {
  const a = { entete: -1, roles: ["date", "compte", "libelle", "montant"] as const };
  const r = convertir([["ré 14/04/2025", "602", "EDF", "111.80"]], { ...a, roles: [...a.roles] }, "ecritures", periode);
  assert.equal((r.lignes[0] as Ecriture).date, "2025-04-14");
  const b = convertir([["60200000 Electricité", "900.00"]], { entete: -1, roles: ["libelle", "montant"] }, "budget", periode);
  assert.deepEqual(b.lignes.map((l) => ({ ...l, id: "" })), [{ id: "", compte: "60200000", libelle: "Electricité", montant: 90000, precedent: null }]);
});

test("dates", () => {
  const cas: [string, string | null][] = [["31/12/2025", "2025-12-31"], ["31.12.25", "2025-12-31"], ["2025-12-31", "2025-12-31"], ["20251231", "2025-12-31"], ["1 févr. 2025", "2025-02-01"], ["3 juillet 2025", "2025-07-03"], ["14/08", "2025-08-14"], ["14 08", "2025-08-14"], ["46022", "2025-12-31"], ["31/02/2025", null], ["texte", null], ["612", null]];
  for (const [s, v] of cas) assert.equal(lireDate(s, periode), v, s);
});

test("CSV : séparateur, guillemets et accents", () => {
  assert.deepEqual(lireCsv('Date;Libellé;Montant\r\n01/02/2025;"VIR; ""EDF""";-12,50\r\n'), [["Date", "Libellé", "Montant"], ["01/02/2025", 'VIR; "EDF"', "-12,50"]]);
  assert.equal(lireCsv("a,b,c\n1,2,3")[1].length, 3);
});

test("relevé bancaire : débit, crédit, suite de libellé et soldes", () => {
  const r = lire("Date;Date valeur;Libellé;Débit;Crédit\n;;ANCIEN SOLDE AU 31/12/2024;;1 000,00\n02/01;02/01;VIR SEPA EDF;50,00;\n;;REF 4455;;\n05/01;05/01;TOTAL ENERGIES;20,00;\n06/01;06/01;VIR RECU;;300,00\n;;TOTAL DES MOUVEMENTS;70,00;300,00\n;;NOUVEAU SOLDE AU 31/01/2025;;1 230,00", "banque");
  const l = r.lignes as Mouvement[];
  assert.deepEqual(l.map((m) => m.montant), [-5000, -2000, 30000]);
  assert.equal(l[0].libelle, "VIR SEPA EDF REF 4455");
  assert.deepEqual([r.ouverture, r.cloture], [100000, 123000]);
  assert.deepEqual([r.ouvertureLe, r.clotureLe], ["2024-12-31", "2025-01-31"]);
  assert.equal(r.ignorees.length, 3);
});

test("grand livre par sections, sans colonne compte", () => {
  const l = lire("Date;Pièce;Libellé;Débit;Crédit\n611 Nettoyage des locaux;;;;\n05/01/2025;F1;Nettoyage janvier;630,00;\n;;Total compte 611;630,00;\n401DUP DUPONT SARL;;;;\n06/01/2025;F1;Facture;;630,00", "ecritures").lignes as Ecriture[];
  assert.deepEqual(l.map((e) => [e.compte, e.debit, e.credit]), [["611", 63000, 0], ["401DUP", 0, 63000]]);
  assert.equal(l[1].nomCompte, "DUPONT SARL");
});

test("relevé de dépenses à montant unique et avoir", () => {
  const l = lire("Compte;Date;Fournisseur;Libellé;Montant TTC\n615;03/02/2025;Durand;Fuite;120,00\n615;09/02/2025;Durand;Avoir;-20,00", "ecritures").lignes as Ecriture[];
  assert.deepEqual(l.map((e) => [e.tiers, e.debit, e.credit]), [["Durand", 12000, 0], ["Durand", 0, 2000]]);
});

test("budget et copropriétaires", () => {
  const b = lire("Compte;Libellé;Budget voté;Réalisé N-1\n601;Eau;9 200,00;8 900,00\nTotal;;9 200,00;8 900,00", "budget").lignes;
  assert.deepEqual(b.map((x) => ("precedent" in x ? [x.compte, x.montant, x.precedent] : [])), [["601", 920000, 890000]]);
  const c = lire("Copropriétaire;Lots;Tantièmes;Provisions appelées;Solde dû\nAdam;1, 12;420;1 500,00;-20,00", "coproprietaires").lignes;
  assert.deepEqual(c.map((x) => ("tantiemes" in x ? [x.nom, x.lots, x.tantiemes, x.appels, x.solde] : [])), [["Adam", "1, 12", 420, 150000, -2000]]);
});

test("OFX et QIF", () => {
  const o = lireOfx("<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20250203120000<TRNAMT>-45.10<NAME>EDF &amp; CO<MEMO>REF 1</STMTTRN>");
  assert.deepEqual(o[1], ["20250203", "EDF & CO REF 1", "-45.10"]);
  assert.deepEqual(lireQif("D03/02/2025\nT-45,10\nPEDF\n^\n")[1], ["03/02/2025", "EDF", "-45,10"]);
});

test("nature du document", () => {
  assert.equal(devinerNature([["Relevé de compte", "IBAN FR76"], ["Ancien solde"]], "janvier.pdf"), "banque");
  assert.equal(devinerNature([["Copropriétaire", "Lots", "Tantièmes"]], "liste.csv"), "coproprietaires");
  assert.equal(devinerNature([["Budget prévisionnel 2025"]], "annexe2.pdf"), "budget");
  assert.equal(devinerNature([["Date", "Compte", "Pièce", "Débit", "Crédit"]], "grand-livre.csv"), "ecritures");
});

test("réimport : pas de doublon ajouté, vrais doublons gardés", () => {
  const csv = "Date;Libellé;Montant\n02/01/2025;CB;-5,00\n02/01/2025;CB;-5,00";
  const a = lire(csv, "banque").lignes as Mouvement[], b = lire(csv + "\n03/01/2025;X;-1,00", "banque").lignes as Mouvement[];
  assert.equal(new Set(a.map((m) => m.id)).size, 2);
  assert.equal(fusionner(a, b).length, 3);
});

test("PDF : colonnes retrouvées par position", () => {
  const b = (x: number, y: number, texte: string): Bout => ({ x, y, texte, fin: x + texte.length * 5 });
  const l = (y: number, d: string, t: string, deb: string, cre: string) => [b(20, y, d), b(80, y, t), ...(deb ? [b(400 - deb.length * 5, y, deb)] : []), ...(cre ? [b(500 - cre.length * 5, y, cre)] : [])];
  const t = enTableau([[b(20, 10, "Date"), b(80, 10, "Libellé"), b(370, 10, "Débit"), b(465, 10, "Crédit"), ...l(30, "02/01", "VIR EDF", "50,00", ""), ...l(45, "03/01", "VIR RECU ADAM", "", "1 300,00"), ...l(60.5, "04/01", "PRLV EAU", "1 120,00", "")]]);
  assert.deepEqual(t[2], ["03/01", "VIR RECU ADAM", "", "1 300,00"]);
  const r = convertir(t, devinerRoles(t, "banque"), "banque", periode).lignes as Mouvement[];
  assert.deepEqual(r.map((m) => m.montant), [-5000, 130000, -112000]);
});

/** Ligne reconnue sur un scan : [texte, début, fin, confiance], en pixels. */
const ligneOcr = (y: number, mots: [string, number, number, number?][], pente = 0): LigneOcr => ({
  baseline: { x0: mots[0][1], x1: mots.at(-1)![2], y0: y + pente * mots[0][1], y1: y + pente * mots.at(-1)![2] },
  words: mots.map(([text, x0, x1, confidence = 95]) => ({ text, confidence, bbox: { x0, x1, y0: y - 30, y1: y } })),
});

test("scan : montants recollés, filets retirés, 1 lu comme une barre", () => {
  const b = enBouts([ligneOcr(100, [["|", 0, 4], ["01/02/2025", 10, 210], ["EDF]", 300, 380], ["1", 1000, 1015], ["234,56", 1040, 1160]]), ligneOcr(200, [["787,", 1000, 1080], ["40", 1100, 1140]]),
    ligneOcr(300, [["|", 1000, 1010], ["476,09", 1025, 1145]]), ligneOcr(400, [["612", 0, 60], ["345,67", 400, 520, 40]])], 1);
  assert.deepEqual(b.map((x) => x.texte), ["01/02/2025", "EDF", "1 234,56", "787,40", "1 476,09", "612", "345,67"]);
  assert.deepEqual(b.filter((x) => x.doute).map((x) => x.texte), ["1 476,09", "345,67"]);
});

test("scan de travers : les mots d'une même ligne gardent la même hauteur", () => {
  const b = enBouts([0, 1, 2].flatMap((i) => [ligneOcr(100 + 40 * i, [["a1", 0, 100], ["b", 200, 300], ["c", 900, 1000]], 0.01), ligneOcr(100 + 40 * i, [["9,00", 2000, 2100]], 0.01)]), 4);
  assert.equal(new Set(b.map((x) => x.y.toFixed(2))).size, 3);
});

test("scan : virgule perdue rétablie et signalée, cases douteuses situées", () => {
  const l = [["Montant"], ["12,50"], ["4 684,06"], ["468406"], ["3,10"], ["2525,179"]], doutes = new Set<string>();
  retablirVirgules(l, doutes);
  assert.deepEqual(l.map((x) => x[0]), ["Montant", "12,50", "4 684,06", "4684,06", "3,10", "2525,179"]);
  assert.deepEqual([...doutes], ["3:0", "5:0"]);
  const comptes = [["601"], ["602"], ["611"], ["614"]]; retablirVirgules(comptes, doutes);
  assert.deepEqual(comptes.flat(), ["601", "602", "611", "614"]);
  const t = new Set<string>(), rangee = (y: number, doute = false): Bout[] => [{ x: 0, fin: 50, y, texte: "01/02/2025" }, { x: 100, fin: 150, y, texte: "EDF" }, { x: 300, fin: 340, y, texte: "12,50", doute }];
  enTableau([[...rangee(10), ...rangee(30, true)]], t);
  assert.deepEqual([...t], ["1:2"]);
});

/** Page dont chaque ligne est une suite de [texte, abscisse]. */
const page = (...l: [string, number][][]): Bout[] => l.flatMap((m, i) => m.map(([texte, x]) => ({ texte, x, fin: x + texte.length * 5, y: 20 + i * 12 })));
const prose = () => page(...Array.from({ length: 12 }, (): [string, number][] => [["Nous vous prions de bien vouloir assister à l'assemblée générale", 40]]));

test("convocation : tableaux repérés parmi les courriers, annexe 2 écartée au profit de l'annexe 3", () => {
  const depense = (d: string): [string, number][] => [[d, 40], ["EDF", 120], ["12,50", 400]];
  const budget = (titre: string) => page([["ANNEXE", 40]], [[titre, 40]], ...["60200000", "61400300", "61600000"].map((c): [string, number][] => [[c, 40], ["Charge courante", 120], ["0.00", 300], ["900.00", 360], ["668.30", 420], ["950.00", 480], ["990.00", 540]]));
  const doc = [prose(), page([["ETAT DES DEPENSES", 40]], [["du 01/07/2025 Au 30/06/2026", 40]], depense("19/11/2025"), depense("20/11/2025"), depense("21/11/2025")), page(depense("22/11/2025"), depense("23/11/2025"), depense("24/11/2025")),
    budget("Compte de gestion général de l'exercice clos"), budget("Compte de gestion pour opérations courantes"), prose()];
  assert.deepEqual(reperer(doc).map((s) => [s.nature, s.pages, s.annexe]), [["ecritures", [1, 2], undefined], ["budget", [4], 3]]);
  const clos = lirePeriode(enTableau([doc[1]]))!;
  assert.deepEqual(clos, { debut: "2025-07-01", fin: "2026-06-30" });
  const t = enTableau([doc[4]]), lu = (debut: string, fin: string) => { const r = convertir(t, rolesAnnexe(t, clos, { debut, fin })!, "budget", { debut, fin }).lignes[0]; return "precedent" in r ? [r.compte, r.montant, r.precedent] : []; };
  assert.deepEqual(lu("2025-07-01", "2026-06-30"), ["60200000", 90000, null]);
  assert.deepEqual(lu("2026-07-01", "2027-06-30"), ["60200000", 95000, 66830]);
  assert.deepEqual(reperer([prose(), prose()]), []);
});

test("situation des copropriétaires : solde débiteur ou créditeur de fin d'exercice, sans tantièmes", () => {
  const t = lireCsv("Nom;Solde en début;;Appels;Solde à approuver;\n;Débiteur;Créditeur;;Débiteur;Créditeur\n0001 MARTIN PAUL;7,85;;22,43;;1,14\n0002 DURAND;;59,53;1775,23;63,92;\n;7,85;59,53;1797,66;63,92;1,14");
  const r = convertir(t, devinerRoles(t, "coproprietaires"), "coproprietaires", periode);
  assert.deepEqual(r.lignes.map((x) => ("tantiemes" in x ? [x.nom, x.tantiemes, x.solde] : [])), [["MARTIN PAUL", 0, -114], ["DURAND", 0, 6392]]);
  assert.ok(r.totaux.includes(6392) && r.totaux.includes(114));
});

test("scan : trois lectures, la majorité l'emporte", () => {
  const b = (texte: string, x: number, y = 10): Bout => ({ texte, x, fin: x + 30, y, doute: true });
  const r = voter([b("200.00", 0), b("12,50", 100), b("EDF", 200), b("7.00", 300)], [[b("900.00", 0), b("12.50", 100), b("EDF", 200), b("1.00", 300), b("55.00", 400)], [b("900.00", 0), b("12.50", 100), b("EDF", 200), b("4.00", 300), b("55.00", 400)]]);
  assert.deepEqual(r.map((x) => [x.texte, !!x.doute]), [["900.00", true], ["12,50", false], ["EDF", true], ["7.00", true], ["55.00", true]]);
  const perdu = voter([b("l'étt", 0), b("EDF", 100)], [[b("7 271,25", 0), b("EDF", 100)]]);
  assert.deepEqual(perdu.map((x) => [x.texte, x.doute]), [["EDF", true], ["7 271,25", true]]);
});
