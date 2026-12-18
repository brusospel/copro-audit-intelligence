// Copropriété fictive : un exercice complet, où des anomalies ont été glissées volontairement.
import { plusJours } from "./format.ts";
import { identifier, nouvelExercice, type Coproprietaire, type Dossier, type Ecriture, type LigneBudget, type Mouvement } from "./modele.ts";
import { nomCompte } from "./plan.ts";

const c = (e: number) => Math.round(e * 100);
const NOMS = ["Adam", "Bertin", "Carlier", "Delmas", "Esteve", "Fabre", "Garnier", "Huet", "Imbert", "Jacquet", "Klein", "Lambert", "Marchal", "Navarro", "Olivier", "Pelletier", "Quentin", "Renard", "Salmon", "Texier", "Urbain", "Vasseur", "Weber", "Zola"];
const PARTS = [420, 385, 440, 410, 395, 430, 450, 380, 415, 425, 405, 435, 390, 445, 420, 400, 410, 455, 385, 430, 440, 395, 425, 415];
const BUDGET: [string, string, number][] = [
  ["601", "Eau froide", 9200], ["602", "Électricité des communs", 3400], ["604", "Produits d'entretien", 420], ["611", "Nettoyage des locaux", 7560], ["614", "Contrats de maintenance", 4860],
  ["615", "Entretien et petites réparations", 5200], ["616", "Assurance de l'immeuble", 5350], ["6211", "Honoraires du syndic", 6240], ["6213", "Frais postaux", 380], ["6222", "Prestations particulières", 600], ["634", "Autres taxes", 290],
];

export function exercice(annee: number, avecAnomalies: boolean) {
  const ecritures: Omit<Ecriture, "id">[] = [], banque: Omit<Mouvement, "id">[] = [];
  const jour = (m: number, j: number) => `${annee}-${String(m).padStart(2, "0")}-${String(j).padStart(2, "0")}`;
  const ecrire = (date: string, journal: string, piece: string, libelle: string, tiers: string, lignes: [string, number, number, string?][]) =>
    lignes.forEach(([compte, d, k, nom]) => ecritures.push({ date, compte, nomCompte: nom ?? nomCompte(compte), journal, piece, libelle, tiers, debit: c(d), credit: c(k) }));
  const releve = (date: string, libelle: string, montant: number, compteId = "courant") => banque.push({ compteId, date, libelle, montant: c(montant), solde: null });
  interface Options { delai?: number; enBanque?: number | null; regle?: boolean; piece?: string }
  const facture = (date: string, tiers: string, compte: string, montant: number, libelle: string, piece: string, o: Options = {}) => {
    ecrire(date, "ACH", piece, libelle, tiers, [[compte, montant, 0], ["401", 0, montant, tiers]]);
    if (o.regle === false) return;
    const paye = plusJours(date, o.delai ?? 12);
    ecrire(paye, "BQ", piece, `Règlement ${tiers} ${piece}`.trim(), tiers, [["401", montant, 0, tiers], ["512", 0, montant]]);
    if (o.enBanque !== null) releve(plusJours(paye, 1), `VIR SEPA ${tiers.toUpperCase()} ${piece}`.trim(), -(o.enBanque ?? montant));
  };
  const hausse = annee === 2024 ? 0.97 : 1;

  if (avecAnomalies) ecrire(jour(1, 1), "AN", "AN2025", "À nouveau au 01/01/2025", "", [["512", 18500, 0], ["502", 9400, 0], ["1031", 0, 6000], ["105", 0, 9400], ["450", 1480, 0, "Copropriétaires"], ["401", 0, 13980, "Fournisseurs"]]);
  if (avecAnomalies) { ecrire(jour(1, 8), "BQ", "R-2024", "Règlement des factures 2024 Lyonnaise Hydro", "Lyonnaise Hydro", [["401", 13980, 0, "Lyonnaise Hydro"], ["512", 0, 13980]]); releve(jour(1, 9), "VIR SEPA LYONNAISE HYDRO SOLDE 2024", -13980); }

  // Appels de fonds trimestriels et règlements des copropriétaires.
  const budget = BUDGET.reduce((s, b) => s + b[2], 0) * hausse, total = PARTS.reduce((s, p) => s + p, 0);
  const soldes = NOMS.map(() => 0);
  [1, 4, 7, 10].forEach((m, t) => NOMS.forEach((nom, i) => {
    const appel = Math.round((budget / 4) * (PARTS[i] / total) * 100) / 100, travaux = Math.round(330 * (PARTS[i] / total) * 100) / 100;
    const piece = `APF${annee}T${t + 1}-${String(i + 1).padStart(2, "0")}`;
    ecrire(jour(m, 2), "APF", piece, `Appel de fonds T${t + 1} ${nom}`, nom, [["4501", appel + travaux, 0, nom], ["701", 0, appel], ["105", 0, travaux]]);
    soldes[i] += appel + travaux;
    // Deux copropriétaires ne paient pas, ou plus.
    if (avecAnomalies && (i === 11 || (i === 19 && t > 1))) return;
    ecrire(jour(m, 9 + (i % 9)), "BQ", `ENC${annee}T${t + 1}-${String(i + 1).padStart(2, "0")}`, `Règlement ${nom} appel T${t + 1}`, nom, [["512", appel + travaux, 0], ["4501", 0, appel + travaux, nom]]);
    releve(jour(m, 10 + (i % 9)), `VIR RECU M OU MME ${nom.toUpperCase()}`, appel + travaux);
    soldes[i] -= appel + travaux;
  }));
  [3, 6, 9, 12].forEach((m, t) => {
    ecrire(jour(m, 20), "BQ", `FT${annee}-${t + 1}`, `Virement au fonds de travaux T${t + 1}`, "", [["502", 330, 0], ["512", 0, 330]]);
    releve(jour(m, 20), "VIR INTERNE LIVRET FONDS DE TRAVAUX", -330); releve(jour(m, 20), "VIR INTERNE DEPUIS COMPTE COURANT", 330, "travaux");
  });

  // Dépenses courantes.
  for (let m = 1; m <= 12; m++) facture(jour(m, 5), "Netclair Services", "611", annee === 2025 ? 630 : 612, `Nettoyage parties communes ${String(m).padStart(2, "0")}/${annee}`, `NS${annee}${String(m).padStart(2, "0")}`);
  [2, 5, 8, 11].forEach((m, t) => facture(jour(m, 18), "Lyonnaise Hydro", "601", [2210, 2340, 2480, 2190][t] * hausse, `Eau froide T${t + 1} ${annee}`, `LH${annee}-${t + 1}`));
  [1, 3, 5, 7, 9, 11].forEach((m, t) => facture(jour(m, 22), "Voltalis Energie", "602", annee === 2025 ? [610, 655, 720, 810, 905, 992][t] : [540, 560, 530, 545, 570, 575][t], `Électricité communs ${String(m).padStart(2, "0")}/${annee}`, `VE${annee}${m}`));
  [1, 4, 7, 10].forEach((m, t) => facture(jour(m, 12), "Ascenseurs Verval", "614", annee === 2025 ? 845 : 820, `Maintenance ascenseur T${t + 1}`, `AV${annee}-${t + 1}`, avecAnomalies && t === 3 ? { enBanque: null } : {}));
  facture(jour(3, 14), "Chaudier Maintenance", "614", 1480 * hausse, `Contrat chaufferie ${annee}`, `CM${annee}`);
  facture(jour(2, 3), "Mutuelle des Toits", "616", annee === 2025 ? 5348 : 5105, `Assurance multirisque immeuble ${annee}`, `MT${annee}`);
  facture(jour(6, 10), "Droguerie Centrale", "604", 212.4, "Produits d'entretien", `DC${annee}-61`);
  facture(jour(10, 15), "Trésor public", "634", 286, `Taxe ordures ${annee}`, `TP${annee}`);
  [3, 6, 9, 12].forEach((m, t) => facture(jour(m, 1), "Cabinet Orvalis", "6211", annee === 2025 ? 1680 : 1520, `Honoraires de gestion T${t + 1} ${annee}`, `CO${annee}-${t + 1}`, { delai: 2 }));
  facture(jour(6, 20), "Cabinet Orvalis", "6213", 344.6 * hausse, `Affranchissements ${annee}`, `CO${annee}-P`, { delai: 2 });
  facture(jour(4, 17), "Serrurerie Blanchet", "615", annee === 2025 ? 1746 : 890, "Remplacement serrure porte de hall", `SB${annee}-44`, avecAnomalies ? { enBanque: 1476 } : {});
  facture(jour(5, 26), "Durand Plomberie", "615", 648, "Fuite colonne montante", `DP${annee}-118`);
  facture(jour(9, 8), "Espaces Verts Martel", "615", 924, "Taille des haies", `EM${annee}-9`);

  if (avecAnomalies) {
    facture(jour(6, 16), "Durand Plomberie", "615", 648, "Fuite colonne montante", "DP2025-118"); // facture payée deux fois
    facture(jour(12, 19), "Netclair Services", "611", 630, "Nettoyage parties communes 12/2025", "NS202512B", { delai: 5 }); // treizième mensualité
    facture(jour(7, 3), "Etancheo", "615", 5640, "Réfection étanchéité toiture des garages", "ET2025-31");
    facture(jour(1, 20), "Voltalis Energie", "602", 418.2, "Solde électricité exercice 2024", "VE2024-S");
    facture(jour(9, 25), "Cabinet Orvalis", "6222", 456, "État daté lot 17", "CO2025-ED", { delai: 2 });
    facture(jour(10, 6), "Cabinet Orvalis", "6222", 48, "Mise en demeure Lambert lot 12", "CO2025-MD", { delai: 2 });
    facture(jour(8, 28), "Divers", "615", 412.5, "Dépannage", "");
    releve(jour(8, 14), "VIR SEPA CABINET ORVALIS REF GESTION", -1250);
    releve(jour(8, 1), "VIR INTERNE VERS COMPTE COURANT", -3000, "travaux"); releve(jour(8, 1), "VIR INTERNE LIVRET FONDS DE TRAVAUX", 3000);
    ecrire(jour(8, 1), "BQ", "FT2025-R", "Virement du fonds de travaux", "", [["512", 3000, 0], ["502", 0, 3000]]);
    ecrire(jour(10, 31), "BQ", "FB2025", "Intérêts débiteurs", "Banque", [["662", 37.4, 0], ["512", 0, 37.4]]); releve(jour(10, 31), "INTERETS DEBITEURS ET COMMISSIONS", -37.4);
    ecrire(jour(11, 17), "BQ", "ATT-1", "Virement reçu à identifier", "", [["512", 320, 0], ["472", 0, 320]]); releve(jour(11, 17), "VIR RECU SCI PALOMA", 320);
    ecrire(jour(12, 30), "OD", "OD2025-7", "Régularisation clés et badges", "", [["606", 96, 0], ["401", 0, 69, "Serrurerie Blanchet"]]);
  }
  return { ecritures, banque, soldes };
}

export function dossierExemple(): Dossier {
  const avant = exercice(2024, false), x = exercice(2025, true);
  const banque = x.banque.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const solde: Record<string, number> = { courant: c(18500), travaux: c(9400) };
  for (const m of banque) m.solde = solde[m.compteId] += m.montant;
  const precedent = nouvelExercice("2024-01-01", "2024-12-31", { id: "exemple-2024", ecritures: identifier<Ecriture>(avant.ecritures.filter((e) => e.compte.startsWith("6")), "e") });
  const actuel = nouvelExercice("2025-01-01", "2025-12-31", {
    id: "exemple-2025", ecritures: identifier<Ecriture>(x.ecritures, "e"), mouvements: identifier<Mouvement>(banque, "b"),
    budget: identifier<LigneBudget>(BUDGET.map(([compte, libelle, m]) => ({ compte, libelle, montant: c(m), precedent: null })), "p"),
    // La liste remise par le syndic oublie 15 tantièmes au lot 24.
    coproprietaires: identifier<Coproprietaire>(NOMS.map((nom, i) => ({ nom, lots: String(i + 1), tantiemes: PARTS[i] - (i === 23 ? 15 : 0), appels: null, solde: c(x.soldes[i] + (i === 11 ? 1480 : 0)) })), "c"),
  });
  actuel.comptesBancaires[0] = { ...actuel.comptesBancaires[0], ouverture: c(18500), cloture: solde.courant };
  actuel.comptesBancaires[1] = { ...actuel.comptesBancaires[1], ouverture: c(9400), cloture: solde.travaux };
  Object.assign(actuel.parametres, { forfaitSyndic: c(6240), seuilConcurrence: c(3000), seuilConseil: c(1500), cotisationTravaux: c(1320) });
  actuel.reponses = { "compte-separe": "oui", "annexes": "oui", "consultation": "oui", "immatriculation": "non", "concurrence": "non", "contrat-type": "oui", "assurance-rc": "oui" };
  return {
    id: "exemple", exemple: true, exercices: [precedent, actuel],
    copro: { nom: "Résidence Les Tilleuls", adresse: "8 rue des Tilleuls, 69000 Lyon", syndic: "Cabinet Orvalis", syndicType: "professionnel", lotsPrincipaux: 24, tantiemes: PARTS.reduce((s, p) => s + p, 0), anneeConstruction: 1974 },
  };
}

/** Les mêmes comptes sans aucune anomalie : ils servent à mesurer ce que les contrôles laissent passer, et leurs fausses alertes. */
export function comptesPropres(): Dossier {
  const d = dossierExemple(), x = exercice(2025, false), avant = exercice(2024, false), ex = d.exercices[1];
  const solde = (compte: string) => x.banque.filter((m) => m.compteId === compte).reduce((s, m) => s + m.montant, 0);
  d.exercices[0].ecritures = identifier<Ecriture>(avant.ecritures.filter((e) => e.compte.startsWith("6")), "e");
  ex.ecritures = identifier<Ecriture>(x.ecritures, "e"); ex.mouvements = identifier<Mouvement>(x.banque, "b");
  ex.comptesBancaires.forEach((b) => { b.ouverture = 0; b.cloture = solde(b.id); });
  return d;
}
