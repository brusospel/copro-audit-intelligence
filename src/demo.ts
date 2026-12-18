// La copropriété de démonstration : quatre exercices et leurs factures en PDF. Noms, SIRET et comptes bancaires sont inventés.
import { dossierExemple, exercice } from "./exemple.ts";
import { date, euros } from "./format.ts";
import { identifier, nouvelExercice, type Dossier, type Ecriture, type Piece, type TypePiece } from "./modele.ts";
import { pdfTexte, type Trace } from "./pdf.ts";
import { ecrireIban, ecrireSiret, empreinteFichier, ibanValide, lireChamps, luhn } from "./pieces.ts";
import { facturesDe } from "./rapprochement.ts";

export interface Fichier { id: string; nom: string; octets: Uint8Array<ArrayBuffer> }

/** SIREN de la série 999 et code banque 99999 : des numéros bien formés, mais inventés. */
const CHIFFRES = [..."0123456789"];
const siret = (n: number) => { const b = `99900${String(n).padStart(3, "0")}`, siren = CHIFFRES.map((c) => b + c).find(luhn)!; return CHIFFRES.map((c) => `${siren}0001${c}`).find(luhn)!; };
const iban = (n: number) => { const corps = `9999900001${String(n).padStart(11, "0")}45`; for (let k = 2; k < 99; k++) { const s = `FR${String(k).padStart(2, "0")}${corps}`; if (ibanValide(s)) return s; } return ""; };
/** Montant avec des espaces ordinaires, seules présentes dans les polices du PDF. */
const prixPdf = (c: number) => euros(c).replace(/[\u202f\u00a0]/g, " ");

function ancien(annee: number, facteur: number) {
  const l = exercice(annee, false).ecritures.filter((e) => e.compte.startsWith("6")).map((e) => ({
    ...e, debit: Math.round(e.debit * facteur), credit: Math.round(e.credit * facteur),
    ...(annee === 2022 && e.tiers === "Netclair Services" ? { tiers: "Propreté du Parc", piece: e.piece.replace("NS", "PP") } : {}),
  }));
  if (annee === 2023) l.push({ date: "2023-09-14", compte: "671", nomCompte: "Travaux décidés par l'assemblée", journal: "ACH", piece: "RF2023-12", libelle: "Ravalement façade sur cour, voté le 12/04/2023", tiers: "Ravalements Fontaine", debit: 1842000, credit: 0 });
  return nouvelExercice(`${annee}-01-01`, `${annee}-12-31`, { id: `exemple-${annee}`, ecritures: identifier<Ecriture>(l, "e") });
}

export async function dossierDemo(jour: string): Promise<{ dossier: Dossier; fichiers: Fichier[] }> {
  const d = dossierExemple(), ex = d.exercices[1];
  d.exercices.unshift(ancien(2022, 0.9), ancien(2023, 0.95));
  ex.coproprietaires.forEach((p, i) => { p.batiment = i < 12 ? "A" : "B"; p.appels = Math.round(p.tantiemes * 435); });
  const absentes = ["CO2025-MD", "TP2025", "OD2025-7", "FB2025", "VE2024-S"];
  const factures = facturesDe(ex.ecritures).filter((f) => f.montant < 0 && f.piece && !absentes.includes(f.piece)), tiers = [...new Set(factures.map((f) => f.tiers))];
  const fichiers: Fichier[] = [], pieces: Piece[] = [], vus = new Set<string>();

  const ranger = async (nom: string, type: TypePiece, traces: Trace[], filets: number[]) => {
    const octets = pdfTexte(traces, filets) as Uint8Array<ArrayBuffer>, id = await empreinteFichier(octets);
    const lignes = new Map<number, Trace[]>();
    for (const t of traces) lignes.set(t.y, [...(lignes.get(t.y) ?? []), t]);
    const texte = [...lignes].sort((a, b) => a[0] - b[0]).map(([, l]) => l.sort((a, b) => a.x - b.x).map((t) => t.texte).join(" ")).join("\n");
    fichiers.push({ id, nom, octets });
    pieces.push({ id, nom, type, taille: octets.length, ajouteLe: jour, exerciceId: ex.id, texte, champs: lireChamps(texte, tiers, [d.copro.syndic, d.copro.nom]), factures: [] });
  };

  for (const f of factures) {
    if (vus.has(f.piece)) continue;
    vus.add(f.piece);
    const n = tiers.indexOf(f.tiers) + 1, sansSiret = f.tiers === "Etancheo";
    // Anomalies glissées dans les documents : RIB changé en cours d'année, RIB commun à deux sociétés, montant mal recopié.
    const compte = f.tiers === "Voltalis Energie" && f.date > "2025-08-01" ? iban(77) : iban(sansSiret ? tiers.indexOf("Cabinet Orvalis") + 1 : n);
    const ttc = f.piece === "DC2025-61" ? 12240 : -f.montant, ht = Math.round(ttc / 1.2);
    await ranger(`${f.piece} ${f.tiers}.pdf`, "facture", [
      { x: 50, y: 70, texte: f.tiers, taille: 18, gras: true }, ...(sansSiret ? [] : [{ x: 50, y: 90, texte: `SIRET ${ecrireSiret(siret(n))}` }]), { x: 50, y: 106, texte: "Société fictive, document de démonstration" },
      { x: 340, y: 130, texte: `Copropriété ${d.copro.nom}`, gras: true }, { x: 340, y: 146, texte: "chez Cabinet Orvalis, syndic" },
      { x: 50, y: 170, texte: `FACTURE N° ${f.piece}`, taille: 15, gras: true }, { x: 50, y: 190, texte: `Date de facture : ${date(f.date)}` },
      { x: 50, y: 250, texte: "Désignation", gras: true }, { x: 470, y: 250, texte: "Montant", gras: true }, { x: 50, y: 280, texte: f.ecritures[0].libelle }, { x: 470, y: 280, texte: prixPdf(ht) },
      { x: 340, y: 340, texte: "Total HT" }, { x: 470, y: 340, texte: prixPdf(ht) }, { x: 340, y: 358, texte: "TVA 20 %" }, { x: 470, y: 358, texte: prixPdf(ttc - ht) },
      { x: 340, y: 380, texte: "Net à payer TTC", gras: true }, { x: 470, y: 380, texte: prixPdf(ttc), gras: true },
      { x: 50, y: 440, texte: `Règlement par virement : IBAN ${ecrireIban(compte)}` },
    ], [258, 320]);
  }
  const contrats: [string, string, number][] = [["Ascenseurs Verval", "Maintenance de l'ascenseur, visite toutes les six semaines", 84500], ["Netclair Services", "Nettoyage des parties communes, deux passages par semaine", 63000]];
  for (const [nom, objet, prix] of contrats) await ranger(`Contrat ${nom}.pdf`, "contrat", [
    { x: 50, y: 70, texte: nom, taille: 18, gras: true }, { x: 50, y: 90, texte: `SIRET ${ecrireSiret(siret(tiers.indexOf(nom) + 1))}` }, { x: 50, y: 150, texte: "Contrat d'entretien", taille: 16, gras: true },
    { x: 50, y: 190, texte: objet }, { x: 50, y: 210, texte: `Prix par échéance : ${prixPdf(prix)} TTC` }, { x: 50, y: 230, texte: "Durée du contrat : un an, tacite reconduction. Résiliation : préavis de trois mois." },
    { x: 50, y: 250, texte: "Révision du prix plafonnée à 3 % par an. Document fictif." },
  ], [165]);

  const avis = (i: number, qui: string, n: number[], commentaire: string) => ({ id: `avis-${i}`, date: `2026-01-${10 + i}`, qui, notes: Object.fromEntries(["reactivite", "clarte", "travaux", "presence", "prix"].map((k, j) => [k, n[j]])), commentaire });
  return { dossier: { ...d, pieces, avis: [avis(1, "Lot 3", [2, 3, 3, 2, 2], "Trois semaines pour une ampoule."), avis(2, "Lot 8", [3, 2, 4, 3, 2], "Les charges sont difficiles à comprendre."), avis(3, "Lot 21", [4, 3, 4, 3, 3], "")] }, fichiers };
}
